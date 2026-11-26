"""
Script to generate the Seq2Seq Text-to-SQL paired dataset from industrial queries.
Directly maps natural language queries to target SQL queries on the 4 relational tables:
- machines
- sensor_readings
- production
- maintenance
"""
import csv
import json
import random
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
OUTPUT_CSV = BASE_DIR / "training" / "text_to_sql.csv"

# Pre-defined query template mappings
TEMPLATES = [
    # 1. GET_LATEST
    ("What is the latest {metric} of {m}?", "SELECT {metric} FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 1;"),
    ("Latest {metric} reading of {m}", "SELECT {metric} FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 1;"),
    ("What is {m} reporting right now for {metric}?", "SELECT {metric} FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 1;"),
    ("Current {metric} of {m}", "SELECT {metric} FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 1;"),
    
    # 2. GET_AVERAGE
    ("What is the average {metric} of {m}?", "SELECT AVG({metric}) FROM sensor_readings WHERE machine_id = '{m}';"),
    ("Average {metric} of {m} in the last 30 minutes", "SELECT AVG({metric}) FROM sensor_readings WHERE machine_id = '{m}' AND timestamp >= datetime('now', '-30 minutes');"),
    ("Mean {metric} for {m} in the last hour", "SELECT AVG({metric}) FROM sensor_readings WHERE machine_id = '{m}' AND timestamp >= datetime('now', '-1 hour');"),
    
    # 3. GET_MAX
    ("Which machine has the highest {metric}?", "SELECT machine_id, MAX({metric}) FROM sensor_readings GROUP BY machine_id ORDER BY MAX({metric}) DESC LIMIT 1;"),
    ("Highest {metric} machine right now", "SELECT machine_id, MAX({metric}) FROM sensor_readings GROUP BY machine_id ORDER BY MAX({metric}) DESC LIMIT 1;"),
    ("What is the maximum {metric} recorded for {m}?", "SELECT MAX({metric}) FROM sensor_readings WHERE machine_id = '{m}';"),
    
    # 4. GET_MIN
    ("Which machine has the lowest {metric}?", "SELECT machine_id, MIN({metric}) FROM sensor_readings GROUP BY machine_id ORDER BY MIN({metric}) ASC LIMIT 1;"),
    ("Lowest energy machine", "SELECT machine_id, MIN(energy) FROM sensor_readings GROUP BY machine_id ORDER BY MIN(energy) ASC LIMIT 1;"),
    ("Minimum {metric} of {m}", "SELECT MIN({metric}) FROM sensor_readings WHERE machine_id = '{m}';"),
    
    # 5. FILTER_DATA
    ("Show machines above {thresh} degrees", "SELECT DISTINCT machine_id FROM sensor_readings WHERE temperature > {thresh};"),
    ("Which machines have temperature greater than {thresh}?", "SELECT DISTINCT machine_id FROM sensor_readings WHERE temperature > {thresh};"),
    ("Show readings with vibration above {v_thresh}", "SELECT * FROM sensor_readings WHERE vibration > {v_thresh};"),
    
    # 6. GET_STATUS
    ("What is the status of {m}?", "SELECT status FROM machines WHERE machine_id = '{m}';"),
    ("Is {m} running or idle?", "SELECT status FROM machines WHERE machine_id = '{m}';"),
    ("Which machines are running?", "SELECT machine_id, machine_name FROM machines WHERE status = 'RUNNING';"),
    ("List all idle machines", "SELECT machine_id, machine_name FROM machines WHERE status = 'IDLE';"),
    
    # 7. GET_PRODUCTION
    ("How many units were produced by {m} today?", "SELECT SUM(units_produced) FROM production WHERE machine_id = '{m}' AND production_date = CURRENT_DATE;"),
    ("Production of {m} today", "SELECT SUM(units_produced) FROM production WHERE machine_id = '{m}' AND production_date = CURRENT_DATE;"),
    ("Total units produced by {m}", "SELECT SUM(units_produced) FROM production WHERE machine_id = '{m}';"),
    
    # 8. GET_MAX_PRODUCTION
    ("Which machine produced the most units today?", "SELECT machine_id, SUM(units_produced) FROM production WHERE production_date = CURRENT_DATE GROUP BY machine_id ORDER BY SUM(units_produced) DESC LIMIT 1;"),
    ("Highest production machine", "SELECT machine_id, SUM(units_produced) FROM production GROUP BY machine_id ORDER BY SUM(units_produced) DESC LIMIT 1;"),
    
    # 9. GET_DEFECTS
    ("How many defective units did {m} produce?", "SELECT SUM(defective_units) FROM production WHERE machine_id = '{m}';"),
    ("Defective count for {m}", "SELECT SUM(defective_units) FROM production WHERE machine_id = '{m}';"),
    
    # 10. GET_MAINTENANCE_STATUS
    ("Which machines are currently under maintenance?", "SELECT machine_id, issue FROM maintenance WHERE status = 'IN_PROGRESS';"),
    ("Show machines being maintained", "SELECT machine_id, issue FROM maintenance WHERE status = 'IN_PROGRESS';"),
    
    # 11. GET_LAST_MAINTENANCE
    ("When was {m} last maintained?", "SELECT m.maintenance_date, e.employee_name, m.issue FROM maintenance m JOIN employees e ON m.employee_id = e.employee_id WHERE m.machine_id = '{m}' ORDER BY m.maintenance_date DESC LIMIT 1;"),
    ("Last maintenance of {m}", "SELECT m.maintenance_date, e.employee_name, m.issue FROM maintenance m JOIN employees e ON m.employee_id = e.employee_id WHERE m.machine_id = '{m}' ORDER BY m.maintenance_date DESC LIMIT 1;"),
    ("When and who did the last maintenance of {m}?", "SELECT m.maintenance_date, e.employee_name, m.issue FROM maintenance m JOIN employees e ON m.employee_id = e.employee_id WHERE m.machine_id = '{m}' ORDER BY m.maintenance_date DESC LIMIT 1;"),
    ("Who did the last maintenance of {m}?", "SELECT m.maintenance_date, e.employee_name, m.issue FROM maintenance m JOIN employees e ON m.employee_id = e.employee_id WHERE m.machine_id = '{m}' ORDER BY m.maintenance_date DESC LIMIT 1;"),
    
    # 12. COMPARE_PRODUCTION
    ("Compare production of {m1} and {m2}", "SELECT machine_id, SUM(units_produced) FROM production WHERE machine_id IN ('{m1}', '{m2}') GROUP BY machine_id;"),
    ("Compare {m1} vs {m2} production", "SELECT machine_id, SUM(units_produced) FROM production WHERE machine_id IN ('{m1}', '{m2}') GROUP BY machine_id;"),
    
    # 13. COMPARE_SENSOR
    ("Compare temperature of {m1} and {m2}", "SELECT machine_id, AVG(temperature) FROM sensor_readings WHERE machine_id IN ('{m1}', '{m2}') GROUP BY machine_id;"),
    ("Compare {metric} of {m1} vs {m2}", "SELECT machine_id, AVG({metric}) FROM sensor_readings WHERE machine_id IN ('{m1}', '{m2}') GROUP BY machine_id;"),
    
    # 14. GET_TREND
    ("Show temperature trend of {m}", "SELECT timestamp, temperature FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 20;"),
    ("Temperature trend {m}", "SELECT timestamp, temperature FROM sensor_readings WHERE machine_id = '{m}' ORDER BY timestamp DESC LIMIT 20;"),
    
    # 15. ANOMALY_CORRELATION
    ("Which machine has high temperature and low production?", "SELECT s.machine_id FROM sensor_readings s JOIN production p ON s.machine_id = p.machine_id WHERE s.temperature > 80 GROUP BY s.machine_id HAVING SUM(p.units_produced) < 100;")
]

MACHINES = [f"M{i:02d}" for i in range(1, 11)]
METRICS = ["temperature", "humidity", "energy", "vibration"]
THRESHOLDS = [60, 70, 75, 80, 85]
V_THRESHOLDS = [3.0, 4.0, 4.5, 5.0]

def generate_pairs():
    pairs = []
    random.seed(42)

    for _ in range(35):
        for tmpl, sql_tmpl in TEMPLATES:
            m = random.choice(MACHINES)
            m1 = random.choice(MACHINES)
            m2 = random.choice([x for x in MACHINES if x != m1])
            metric = random.choice(METRICS)
            thresh = random.choice(THRESHOLDS)
            v_thresh = random.choice(V_THRESHOLDS)

            nl = tmpl.format(m=m, m1=m1, m2=m2, metric=metric, thresh=thresh, v_thresh=v_thresh)
            sql = sql_tmpl.format(m=m, m1=m1, m2=m2, metric=metric, thresh=thresh, v_thresh=v_thresh)

            pairs.append((nl, sql))

    # De-duplicate while preserving order
    seen = set()
    unique_pairs = []
    for nl, sql in pairs:
        if nl.lower() not in seen:
            seen.add(nl.lower())
            unique_pairs.append((nl, sql))

    print(f"Generated {len(unique_pairs)} distinct (Natural Language, SQL) training pairs.")
    with open(OUTPUT_CSV, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["input_text", "target_sql"])
        for nl, sql in unique_pairs:
            writer.writerow([nl, sql])

    print(f"Saved to: {OUTPUT_CSV}")

if __name__ == "__main__":
    generate_pairs()
