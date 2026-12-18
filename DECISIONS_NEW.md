# New Decisions Log

Format: `id | choice | why`

| ID | Choice | Why |
|---|---|---|
| D15 | 6-factor Explainable Placement & Ergonomics | Velocity (30%), Zone (20%), Capacity (15%), Distance (15%), Weight/Level Ergonomics (10%), Compatibility (10%). Heavy items (>=1kg) prefer Level 1-2 to reduce picker strain. Legacy 4/5-factor scoring preserved when explainable: false for 100% test compatibility. |
| D16 | Pick-Face Replenishment Trigger & Deduplication | Pick-face bins (zone_role='PICK_FACE') trigger REPLENISH floor task when current_qty < min_qty and reserve stock exists. Duplicate open/claimed tasks for the same bin and SKU are suppressed. 3-scan execution moves stock BIN -> BIN via postLedger. |
| D17 | Re-Slotting What-If Benefit/Effort Threshold & Approval | Simulation evaluates fast-moving, heavy, and slow-moving items. Requires estimated_time_saving_sec / effort_cost_sec >= 2.0 (configurable via reslot.benefit_effort_ratio). Manager approval atomically converts run to APPROVED and generates RELOCATE floor tasks. |
