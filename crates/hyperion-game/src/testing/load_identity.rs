//! Every scenario saved in mid-run, restored and played on beside the game that was never saved (plan
//! G03, T14.b).

use super::*;

#[test]
fn load_identity_holds_for_every_scenario() {
    let at = [1, SCENARIO_TICKS / 2, SCENARIO_TICKS - 1];
    for (name, scenario) in scenarios() {
        assert_load_identity(name, &scenario, SCENARIO_TICKS, &at);
    }
}

#[test]
fn load_identity_names_the_column_that_differs() {
    let scenarios = scenarios();
    let (_, stepped) = scenarios
        .iter()
        .find(|(name, _)| *name == "stepped")
        .unwrap();
    let saved_at = SCENARIO_TICKS / 2;
    let snapshot = stepped.run(saved_at).0.snapshot();
    let differs = |snapshot| {
        let found = load_divergence(stepped, snapshot, SCENARIO_TICKS);
        found.map(|found| found.to_string())
    };
    assert_eq!(differs(snapshot.clone()), None);

    let mut changed = snapshot;
    changed.world_mut().test.level.values[4].0 += 1.0;
    assert_eq!(
        differs(changed).unwrap(),
        "after Tick(320) in TestColumns.level",
        "at once, before a tick is played"
    );
}
