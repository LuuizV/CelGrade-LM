"""Local CP-SAT worker. Input and output travel through standard streams."""
from collections import defaultdict
import json
import sys
from time import monotonic
from uuid import uuid4

from ortools.sat.python import cp_model


def emit(**message):
    print(json.dumps(message, ensure_ascii=True), flush=True)


def build(data):
    model = cp_model.CpModel()
    period = data["period"]
    db = data["db"]
    offers = {o["id"]: o for o in db["offers"] if o["period"] == period}
    teachers = {t["id"]: t for t in db["teachers"]}
    rooms = {r["id"]: r for r in db["rooms"]}
    cohorts = {c["id"]: c for c in db["cohorts"]}
    fixed = data["fixed"]
    resources = defaultdict(list)
    groups = defaultdict(list)
    occupancy = defaultdict(list)
    assignments = {}
    preferences = []
    block_phase = {}

    def place(o, lesson, v):
        shift = int(bool(o.get("afternoon") or lesson.get("practiceAfternoon")))
        session = lesson.get("practiceSession")
        kind = lesson.get("kind", "normal")
        start = lesson["day"] * 6 + lesson["slot"]
        if session is not None:
            key = (shift, o["cohort"], start // 2)
            if key not in block_phase:
                block_phase[key] = model.new_bool_var("")
            model.add(block_phase[key] == session - 1).only_enforce_if(v)
        for s in range(start, start + lesson["length"]):
            resources["teacher", shift, o["teacher"], s].append(v)
            if lesson["room"]:
                resources["room", shift, lesson["room"], s].append(v)
            occupancy[o["id"], kind, session, shift * 30 + s].append(v)
            if o.get("cohort"):
                groups[shift, o["cohort"], s].append((v, session, o["subject"]))

    for lesson in fixed:
        place(offers[lesson["offer"]], lesson, model.new_constant(1))
    for oid, o in offers.items():
        teacher = teachers[o["teacher"]]
        practice = o.get("practiceLoad", 0)
        tasks = [("normal", None, o["load"] - practice, o.get("room", ""))]
        sessions = (1, 2) if o.get("splitPractice") else (None,)
        tasks.extend(("practice", s, practice // len(sessions), o.get("practiceRoom", "")) for s in sessions)
        for kind, session, load, required in tasks:
            practice_afternoon = kind == "practice" and o.get("practiceAfternoon", False)
            shift = int(bool(o.get("afternoon") or practice_afternoon))
            available = teacher.get("afternoonAvailable", [1] * 30) if shift else teacher["available"]
            remaining = load - sum(
                l["length"] for l in fixed
                if l["offer"] == oid and l.get("kind", "normal") == kind and l.get("practiceSession") == session
            )
            if remaining < 0 or (session is None and remaining % 2):
                return None
            if not remaining:
                continue
            preferred = required or cohorts.get(o.get("cohort"), {}).get("room")
            counts = [(2, remaining // 2)]
            if remaining % 2:
                counts.append((1, 1))
            for length, count in counts:
                if not count:
                    continue
                choices = []
                for start in range(30):
                    if start % 6 + length > 6 or (length == 2 and start % 2):
                        continue
                    slots = range(start, start + length)
                    if not all(available[s] for s in slots):
                        continue
                    eligible_rooms = [""] if required is None else [required] if required else rooms
                    for rid in eligible_rooms:
                        if rid and not shift and not all(rooms[rid]["available"][s] for s in slots):
                            continue
                        key = (oid, kind, session, length, start, rid)
                        v = model.new_bool_var("")
                        lesson = dict(offer=oid, day=start // 6, slot=start % 6, length=length, room=rid, locked=False)
                        if kind == "practice":
                            lesson["kind"] = kind
                        if practice_afternoon:
                            lesson["practiceAfternoon"] = True
                        if session is not None:
                            lesson["practiceSession"] = session
                        assignments[key] = (v, lesson)
                        choices.append(v)
                        place(o, lesson, v)
                        if preferred and rid == preferred:
                            preferences.append(length * v)
                model.add(sum(choices) == count)

    for values in resources.values():
        model.add_at_most_one(values)
    for items in groups.values():
        model.add(sum((1 if session else 2) * v for v, session, _ in items) <= 2)
        by_subject = defaultdict(list)
        for v, session, subject in items:
            if session:
                by_subject[subject].append(v)
        for values in by_subject.values():
            model.add_at_most_one(values)
    simultaneous = []
    for items in groups.values():
        split = [v for v, session, _ in items if session]
        if len(split) < 2:
            continue
        paired = model.new_bool_var("")
        model.add(sum(split) == 2).only_enforce_if(paired)
        model.add(sum(split) < 2).only_enforce_if(paired.Not())
        simultaneous.append(paired)
    return model, assignments, offers, occupancy, groups, preferences, simultaneous


def add_objective(problem, data):
    model, assignments, offers, occupancy, groups, preferences, simultaneous = problem
    attended, fulfilled = [], []
    occupancy_flags = {}
    by_subject = defaultdict(list)
    for oid, o in offers.items():
        by_subject[o["subject"]].append(oid)
    for graduate in data["db"]["graduates"]:
        if not graduate["active"] or graduate["period"] != data["period"]:
            continue
        uses = defaultdict(list)
        subjects = []
        for subject in graduate["subjects"]:
            choices = []
            for oid in by_subject[subject]:
                sessions = (1, 2) if offers[oid].get("splitPractice") else (None,)
                for session in sessions:
                    chosen = model.new_bool_var("")
                    choices.append(chosen)
                    for slot in range(60):
                        possible = (occupancy[oid, "normal", None, slot] +
                                    occupancy[oid, "practice", session, slot])
                        if not possible:
                            continue
                        key = oid, session, slot
                        if key not in occupancy_flags:
                            occupied = model.new_bool_var("")
                            model.add(occupied == sum(possible))
                            occupancy_flags[key] = occupied
                        occupied = occupancy_flags[key]
                        together = model.new_bool_var("")
                        model.add(together <= chosen)
                        model.add(together <= occupied)
                        model.add(together >= chosen + occupied - 1)
                        uses[slot].append(together)
            credited = model.new_bool_var("")
            model.add(sum(choices) == credited)
            subjects.append(credited)
        full = model.new_bool_var("")
        model.add_min_equality(full, subjects) if subjects else model.add(full == 1)
        attended.append(full)
        fulfilled.extend(subjects)
        for values in uses.values():
            model.add_at_most_one(values)

    gaps = []
    for shift, cohort in sorted({(shift, cohort) for shift, cohort, _ in groups}):
        for day in range(5):
            occupied = []
            for slot in range(day * 6, day * 6 + 6):
                active = model.new_bool_var("")
                values = [v for v, _, _ in groups[shift, cohort, slot]]
                if values:
                    model.add_max_equality(active, values)
                else:
                    model.add(active == 0)
                occupied.append(active)
            for i in range(1, 5):
                before, after, gap = (model.new_bool_var("") for _ in range(3))
                model.add_max_equality(before, occupied[:i])
                model.add_max_equality(after, occupied[i + 1:])
                model.add_min_equality(gap, [before, after, occupied[i].Not()])
                gaps.append(gap)
    total_load = sum(o["load"] for o in offers.values())
    gap_weight = total_load + 1
    practice_weight = gap_weight * (len(gaps) + 1)
    subject_weight = practice_weight * (len(simultaneous) + 1)
    graduate_weight = subject_weight * (len(fulfilled) + 1)
    model.maximize(graduate_weight * sum(attended) + subject_weight * sum(fulfilled)
                   + practice_weight * sum(simultaneous)
                   + gap_weight * (len(gaps) - sum(gaps))
                   + sum(preferences))
    return attended, graduate_weight


def solve(problem, limit, seed, workers=1):
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = limit
    solver.parameters.num_search_workers = workers
    solver.parameters.random_seed = seed % (2**31 - 1)
    return solver, solver.solve(problem[0])


def lessons_for(data, problem, solver):
    return data["fixed"] + [
        dict(lesson, id=uuid4().hex)
        for v, lesson in problem[1].values() if solver.value(v)
    ]


def run(data):
    feasible = (cp_model.FEASIBLE, cp_model.OPTIMAL)
    seed = data["seed"]
    emit(status="progress", phase="searching")
    first = build(data)
    if first is None:
        emit(status="invalid_fixed")
        return
    first[0].maximize(sum(first[-1]))
    solver, status = solve(first, 7, seed)
    if status not in feasible:
        emit(status={cp_model.INFEASIBLE: "infeasible", cp_model.UNKNOWN: "timeout"}.get(status, "error"))
        return
    chosen = {key for key, (v, _) in first[1].items() if solver.value(v)}
    emit(status="candidate", lessons=lessons_for(data, first, solver))
    emit(status="progress", phase="attendance")
    optimized = first
    model, assignments, *_ = optimized
    attended, weight = add_objective(optimized, data)
    upper = len(attended)
    best_attended = None
    probe_deadline = monotonic() + 8
    while upper > 0:
        remaining = probe_deadline - monotonic()
        if remaining <= 0:
            break
        probe = model.clone()
        probe.clear_objective()
        flags = [probe.get_bool_var_from_proto_index(v.index) for v in attended]
        probe.add(sum(flags) == upper)
        trial, trial_status = solve((probe,), min(3.0, remaining), seed, 4)
        if trial_status == cp_model.INFEASIBLE:
            upper -= 1
            model.add(sum(attended) <= upper)
        elif trial_status in feasible:
            best_attended = upper
            model.add(sum(attended) == upper)
            chosen = {key for key, (v, _) in assignments.items()
                      if trial.value(probe.get_bool_var_from_proto_index(v.index))}
            emit(status="candidate", lessons=lessons_for(data, optimized, trial))
            break
        else:
            break

    for key, (v, _) in assignments.items():
        model.add_hint(v, int(key in chosen))
    emit(status="progress", phase="optimizing")
    solver, status = solve(optimized, 10, seed, 4)
    if status in feasible:
        present = sum(solver.value(v) for v in attended)
        best_attended = max(present, best_attended or 0)
        upper = min(upper, int(solver.best_objective_bound) // weight)
        emit(status="candidate", lessons=lessons_for(data, optimized, solver))
    emit(status="complete", maximum=best_attended is not None and best_attended == upper, attended=best_attended)

if __name__ == "__main__":
    try:
        run(json.load(sys.stdin.buffer))
    except Exception:
        emit(status="error")
        raise
