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
        teacher = teachers[o["teacher"]]
        normal, practice = offer_loads(o)
        if o.get("splitPractice") and practice != 4:
            return None
        tasks = [("normal", None, normal, o.get("room", ""))]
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
            o["subject"] == p["subject"] or o["teacher"] == p["teacher"] or
            (o.get("practiceRoom") and o.get("practiceRoom") == p.get("pract