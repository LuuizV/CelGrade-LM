"""Local CP-SAT worker. Input and output travel through standard streams."""
from collections import defaultdict
import json
import sys
from time import monotonic
from uuid import uuid4

from ortools.sat.python import cp_model


def emit(**message):
    print(json.dumps(message, ensure_ascii=True), flush=True)


def offer_loads(o):
    stored = o.get("practiceLoad", 0)
    return o["load"] - stored, (stored * 2 if o.get("splitPractice") and stored == 2 else stored)


def offer_teachers(o):
    return list(dict.fromkeys([o['teacher']] + ([o['secondTeacher']] if o.get('secondTeacher') else [])))


def build(data, diagnosis=None):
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
    theory_blocks = defaultdict(list)
    assumptions = {}
    offer_assumptions = {}
    practice_start = {oid: model.new_int_var(0, 60, "") for oid, o in offers.items()
                      if all(offer_loads(o))}

    def place(o, lesson, v):
        shift = int(bool(o.get("afternoon") or lesson.get("practiceAfternoon")))
        session = lesson.get("practiceSession")
        kind = lesson.get("kind", "normal")
        start = lesson["day"] * 6 + lesson["slot"]
        if o["id"] in practice_start:
            week_slot = lesson["day"] * 12 + shift * 6 + lesson["slot"]
            boundary = practice_start[o["id"]]
            if kind == "normal":
                model.add(boundary >= week_slot + lesson["length"]).only_enforce_if(v)
            else:
                model.add(boundary <= week_slot).only_enforce_if(v)
        if kind == "normal":
            theory_blocks[o["id"], lesson["day"]].append(v)
        if session is not None:
            key = (shift, o["cohort"], start // 2)
            if key not in block_phase:
                block_phase[key] = model.new_bool_var("")
            model.add(block_phase[key] == session - 1).only_enforce_if(v)
        for s in range(start, start + lesson["length"]):
            for tid in offer_teachers(o):
                resources["teacher", shift, tid, s].append(v)
            if lesson["room"]:
                resources["room", shift, lesson["room"], s].append(v)
            occupancy[o["id"], kind, session, shift * 30 + s].append(v)
            if o.get("cohort"):
                groups[shift, o["cohort"], s].append((v, session, o["subject"]))

    for lesson in fixed:
        if lesson["length"] != 2 or lesson["slot"] % 2:
            return None
        place(offers[lesson["offer"]], lesson, model.new_constant(1))
    for oid, o in offers.items():
        required_offer = None
        if diagnosis is not None:
            required_offer = model.new_bool_var("")
            assumptions[required_offer.index] = oid
            offer_assumptions[oid] = required_offer
            model.add_assumption(required_offer)
        offer_staff = [teachers[tid] for tid in offer_teachers(o)]
        normal, practice = offer_loads(o)
        if o.get("splitPractice") and practice != 4:
            return None
        tasks = [("normal", None, normal, o.get("room", ""))]
        sessions = (1, 2) if o.get("splitPractice") else (None,)
        tasks.extend(("practice", s, practice // len(sessions), o.get("practiceRoom", "")) for s in sessions)
        for kind, session, load, required in tasks:
            practice_afternoon = kind == "practice" and o.get("practiceAfternoon", False)
            shift = int(bool(o.get("afternoon") or practice_afternoon))
            availability = [t.get("afternoonAvailable", [1] * 30) if shift else t["available"] for t in offer_staff]
            remaining = load - sum(
                l["length"] for l in fixed
                if l["offer"] == oid and l.get("kind", "normal") == kind and l.get("practiceSession") == session
            )
            if remaining < 0 or remaining % 2:
                return None
            if not remaining:
                continue
            preferred = required or cohorts.get(o.get("cohort"), {}).get("room")
            counts = [(2, remaining // 2)]
            for length, count in counts:
                if not count:
                    continue
                choices = []
                starts = set()
                for start in range(30):
                    if start % 6 + length > 6 or (length == 2 and start % 2):
                        continue
                    slots = range(start, start + length)
                    if not all(a[s] for a in availability for s in slots):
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
                        starts.add(start)
                        place(o, lesson, v)
                        if preferred and rid == preferred:
                            preferences.append(length * v)
                demand = model.add(sum(choices) == count)
                if required_offer is not None:
                    demand.only_enforce_if(required_offer)
                    if len(starts) < count:
                        diagnosis["shortages"].append(dict(offer=oid, kind=kind, session=session,
                            afternoon=bool(shift), length=length, needed=count, available=len(starts)))
                    if session and not any(l["offer"] == oid for l in fixed):
                        split = diagnosis["split"].setdefault(oid, [set(), 0, bool(shift)])
                        split[0].update(start // 2 for start in starts)
                        split[1] += count

    # Rodízios explícitos: P1 com P1, P2 com P2, blocos consecutivos.
    for oid, o in offers.items():
        partner = o.get("rotationPartner")
        if not partner:
            continue
        p = offers.get(partner)
        if (not p or partner == oid or p.get("rotationPartner") != oid or
            not o.get("splitPractice") or not p.get("splitPractice") or
            not o.get("cohort") or o["cohort"] != p["cohort"] or
            o["subject"] == p["subject"] or set(offer_teachers(o)) & set(offer_teachers(p)) or
            (o.get("practiceRoom") and o.get("practiceRoom") == p.get("practiceRoom")) or
            bool(o.get("practiceAfternoon")) != bool(p.get("practiceAfternoon"))):
            return None
        if oid > partner:
            continue
        shift = 30 if o.get("practiceAfternoon") else 0
        guards = [offer_assumptions[oid], offer_assumptions[partner]] if diagnosis is not None else []
        for start in range(0, 30, 2):
            i = shift + start
            for session in (1, 2):
                constraint = model.add(sum(occupancy[oid, "practice", session, i]) ==
                                       sum(occupancy[partner, "practice", session, i]))
                if guards:
                    constraint.only_enforce_if(guards)
            adjacent = [shift + j for j in (start-2, start+2) if 0 <= j < 30 and j//6 == start//6]
            constraint = model.add(sum(occupancy[oid, "practice", 1, i]) <=
                                   sum(v for j in adjacent for v in occupancy[oid, "practice", 2, j]))
            if guards:
                constraint.only_enforce_if(guards)

    # Cada oferta pode ocupar somente um bloco teórico por dia.
    for values in theory_blocks.values():
        model.add_at_most_one(values)
    consecutive_theory = []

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
    if diagnosis is not None:
        diagnosis["assumptions"] = assumptions
    return model, assignments, offers, occupancy, groups, preferences, simultaneous, consecutive_theory


def add_objective(problem, data):
    model, assignments, offers, occupancy, groups, preferences, simultaneous, consecutive_theory = problem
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
    total_load = sum(sum(offer_loads(o)) for o in offers.values())
    gap_weight = total_load + 1
    practice_weight = gap_weight * (len(gaps) + 1)
    theory_weight = practice_weight * (len(simultaneous) + 1)
    subject_weight = theory_weight * (len(consecutive_theory) + 1)
    graduate_weight = subject_weight * (len(fulfilled) + 1)
    model.maximize(graduate_weight * sum(attended) + subject_weight * sum(fulfilled)
                   + theory_weight * (len(consecutive_theory) - sum(consecutive_theory))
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


def teacher_block_shortages(data, offer_ids):
    db = data["db"]
    teachers = {t["id"]: t for t in db["teachers"]}
    loads = defaultdict(lambda: [0, []])
    for o in db["offers"]:
        if o["id"] not in offer_ids:
            continue
        normal, practice = offer_loads(o)
        morning_or_afternoon = bool(o.get("afternoon"))
        for tid in offer_teachers(o):
            loads[tid, morning_or_afternoon][0] += normal // 2
            if practice:
                afternoon = morning_or_afternoon or bool(o.get("practiceAfternoon"))
                periods_per_session = practice // 2
                demand = loads[tid, afternoon]
                if o.get("splitPractice"):
                    demand[0] += (periods_per_session // 2) * 2
                    if periods_per_session % 2:
                        demand[1].append(2)
                else:
                    demand[0] += periods_per_session

    shortages = []
    for (teacher, afternoon), (doubles, singles) in loads.items():
        resource = teachers[teacher]
        available = resource.get("afternoonAvailable", [1] * 30) if afternoon else resource["available"]
        blocks = [available[start:start+2] for start in range(0, 30, 2)]
        complete = sum(all(block) for block in blocks)
        usable = [i for i, block in enumerate(blocks) if any(block)]
        needed = doubles + max((sum(singles) + 1) // 2, max(singles, default=0))
        if needed > len(usable) or doubles > complete:
            ids = [o["id"] for o in db["offers"] if o["id"] in offer_ids and teacher in offer_teachers(o)
                   and ((bool(o.get("afternoon")) == afternoon and offer_loads(o)[0] > 0)
                        or (offer_loads(o)[1] and
                            bool(o.get("afternoon") or o.get("practiceAfternoon")) == afternoon))]
            shortages.append(dict(teacher=teacher, afternoon=afternoon, needed=needed, available=len(usable),
                                  doubles=doubles, complete=complete, blocks=usable, offers=ids))
    return shortages


def explain_infeasible(data):
    diagnosis = {"shortages": [], "split": {}}
    problem = build(data, diagnosis)
    if problem is None:
        return {}
    shortages = diagnosis["shortages"]
    for oid, (blocks, needed, afternoon) in diagnosis["split"].items():
        if len(blocks) < needed and not any(row["offer"] == oid for row in shortages):
            shortages.append(dict(offer=oid, kind="practice", afternoon=afternoon,
                needed=needed, available=len(blocks), length=2, split=True))
    teacher_shortages = teacher_block_shortages(data, set(problem[2]))
    if shortages or teacher_shortages:
        return {"shortages": shortages, "teachers": teacher_shortages}
    if data["fixed"]:
        without_locks = build({**data, "fixed": []})
        if without_locks is not None:
            _, status = solve(without_locks, 3, data["seed"])
            if status in (cp_model.FEASIBLE, cp_model.OPTIMAL):
                return {"unlock": True}
    solver, status = solve(problem, 5, data["seed"])
    if status == cp_model.INFEASIBLE:
        return {"offers": [diagnosis["assumptions"][i]
                           for i in solver.sufficient_assumptions_for_infeasibility()]}
    return {}


def run(data):
    feasible = (cp_model.FEASIBLE, cp_model.OPTIMAL)
    seed = data["seed"]
    emit(status="progress", phase="searching")
    first = build(data)
    if first is None:
        emit(status="invalid_fixed")
        return
    simultaneous, consecutive_theory = first[-2:]
    first[0].maximize(sum(simultaneous) - (len(simultaneous) + 1) * sum(consecutive_theory))
    solver, status = solve(first, 7, seed)
    if status not in feasible:
        if status == cp_model.INFEASIBLE:
            emit(status="infeasible", **explain_infeasible(data))
        else:
            emit(status="timeout" if status == cp_model.UNKNOWN else "error")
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
