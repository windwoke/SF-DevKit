use sqlx::SqlitePool;

use super::models::ApexClassMeta;

/// Search Apex test classes from the org with SQLite cache (10-min TTL).
/// Delegates to the shared apex_test discovery so Deployer and Apex Test
/// Runner agree on what counts as a test class (`@isTest` / `testMethod`
/// detection on class bodies, not name guessing), then applies a local SQL
/// LIKE search on the cached accurate results.
pub async fn search_apex_test_classes(
    pool: &SqlitePool,
    org_id: &str,
    keyword: &str,
) -> anyhow::Result<Vec<ApexClassMeta>> {
    let classes = crate::apex_test::discovery::list_org_test_classes(pool, org_id, false).await?;

    let needle = keyword.to_lowercase();
    Ok(classes
        .into_iter()
        .filter(|c| c.name.to_lowercase().contains(&needle))
        .take(20)
        .map(|c| ApexClassMeta {
            id: c.id.unwrap_or_default(),
            name: c.name,
        })
        .collect())
}

/// Scan the working directory for Apex test classes.
/// Delegates to the shared `apex_test::discovery::scan_directory` so hidden
/// directories, deep SFDX layouts, and `@isTest`/`testMethod` detection stay
/// consistent across Deployer and Apex Test Runner.
pub fn scan_local_test_classes(working_dir: &str) -> Vec<ApexClassMeta> {
    let Ok(scan) = crate::apex_test::discovery::scan_directory(working_dir) else {
        return vec![];
    };
    let mut classes: Vec<ApexClassMeta> = scan
        .test_classes
        .into_iter()
        .map(|c| ApexClassMeta {
            id: c.id.unwrap_or_default(),
            name: c.name,
        })
        .collect();
    classes.sort_by(|a, b| a.name.cmp(&b.name));
    classes
}
