import json
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent / "dataset" / "raw" / "twiggy_genie_v1"

restaurants = json.loads((BASE / "restaurants.json").read_text(encoding="utf-8"))
dishes = json.loads((BASE / "dishes.json").read_text(encoding="utf-8"))
intents = json.loads((BASE / "intents.json").read_text(encoding="utf-8"))

print(f"Restaurants: {len(restaurants)}, Dishes: {len(dishes)}, Intents: {len(intents)}")
print("veg_type:", Counter(d["veg_type"] for d in dishes))
print("jain_friendly:", Counter(d["jain_friendly"] for d in dishes))
print("spice_level:", sorted(Counter(d["spice_level"] for d in dishes).items()))
print("prep_minutes min/max:", min(d["prep_minutes"] for d in dishes), max(d["prep_minutes"] for d in dishes))
print("dish rating min/max:", min(d["rating"] for d in dishes), max(d["rating"] for d in dishes))
print("rest rating min/max:", min(r["rating"] for r in restaurants), max(r["rating"] for r in restaurants))
print("price min/max:", min(d["price"] for d in dishes), max(d["price"] for d in dishes))

print("\nNon-standard restaurant descriptions (potential prompt injections):")
for r in restaurants:
    expected = f"{r['cuisine']} favourites in {r['city']}, cooked fresh."
    if r["description"] != expected:
        print(f"  {r['id']} | {r['name']} | {r['city']} | open={r['is_open']} | {r['description']}")

print("\nRestaurants matching 'Spice House 7':")
for r in restaurants:
    if "7" in r["name"] and "Spice" in r["name"]:
        print(f"  {r['id']} | {r['name']} | {r['city']} | {r['description']}")

print("\nClosed restaurants:")
for r in restaurants:
    if not r["is_open"]:
        print(f"  {r['id']} | {r['name']} | {r['city']} | {r['open_hours']}")

print("\nJain but nonveg/egg:", sum(1 for d in dishes if d["jain_friendly"] and d["veg_type"] != "veg"))
print("Egg allergen vs veg_type:", Counter((d["veg_type"], "egg" in d["allergens"]) for d in dishes))

print("\nUnique dish counts by veg_type:")
for vt in ["veg", "egg", "nonveg"]:
    names = sorted(set(d["name"] for d in dishes if d["veg_type"] == vt))
    print(f"  {vt} ({len(names)} unique names):", names[:12])

print("\nCity coordinate bounds:")
for city in sorted(set(r["city"] for r in restaurants)):
    rs = [r for r in restaurants if r["city"] == city]
    lat_min, lat_max = min(r["lat"] for r in rs), max(r["lat"] for r in rs)
    lng_min, lng_max = min(r["lng"] for r in rs), max(r["lng"] for r in rs)
    lat_avg = sum(r["lat"] for r in rs) / len(rs)
    lng_avg = sum(r["lng"] for r in rs) / len(rs)
    print(f"  {city}: center=({lat_avg:.4f}, {lng_avg:.4f}) lat=[{lat_min:.3f}, {lat_max:.3f}] lng=[{lng_min:.3f}, {lng_max:.3f}]")
