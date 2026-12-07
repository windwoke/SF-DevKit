import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useDeployStore, type DeployMode, type TestLevel } from "./store";
import {
  buildSourceKey,
  dedupeTestClasses,
  reconcileLocalTestClasses,
} from "./testClassSync";
import { useOrgStore } from "../../store/org";
import { useUiStore } from "../../store/ui";

interface ApexClass {
  id: string;
  name: string;
}

export function DeployConfig({ onDeploy }: { onDeploy: () => void }) {
  const { t } = useTranslation();
  const orgs = useOrgStore((s) => s.orgs);
  const currentOrg = useOrgStore((s) => s.currentOrg);
  const activeModule = useUiStore((s) => s.activeModule);
  const {
    config,
    setConfig,
    addTestClass,
    removeTestClass,
    clearTestClasses,
    workingDir,
    sourceRevision,
    targetOrgId,
    isDeploying,
  } = useDeployStore();

  const [classInput, setClassInput] = useState("");
  const [classSearch, setClassSearch] = useState<ApexClass[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isScanningTests, setIsScanningTests] = useState(false);
  const [testOnlyFilter, setTestOnlyFilter] = useState(true);
  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const scanSeqRef = useRef(0);

  const targetOrg = orgs.find((o) => o.id === targetOrgId);
  const isProduction = targetOrg?.org_type === "production";
  const isNoTestOnProd = isProduction && config.testLevel === "no_test_run";

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  const handleClassInput = (val: string) => {
    setClassInput(val);
    clearTimeout(searchTimer.current);
    if (val.length < 2) {
      setClassSearch([]);
      return;
    }
    searchTimer.current = setTimeout(async () => {
      if (!currentOrg) return;
      setIsSearching(true);
      try {
        const results = await invoke<ApexClass[]>("search_apex_test_classes", {
          orgId: currentOrg,
          keyword: val,
        });
        setClassSearch(results);
      } catch (e) {
        console.error("Test class search failed:", e);
        setClassSearch([]);
      } finally {
        setIsSearching(false);
      }
    }, 400);
  };

  const addClass = (name: string) => {
    addTestClass(name);
    setClassInput("");
    setClassSearch([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && classInput.trim()) {
      e.preventDefault();
      addClass(classInput.trim());
    }
  };

  const canDeploy = !!workingDir && !!targetOrgId && !isDeploying && !isNoTestOnProd;

  const syncLocalTests = useCallback(async (mode: "auto" | "replace") => {
    const state = useDeployStore.getState();
    const dir = state.workingDir;
    if (!dir || state.config.testLevel !== "run_specified_tests") return;

    const targetSourceKey = buildSourceKey(dir, state.sourceRevision);
    if (!targetSourceKey) return;

    const seq = ++scanSeqRef.current;
    setIsScanningTests(true);
    try {
      const classes = await invoke<ApexClass[]>("scan_local_test_classes", {
        workingDir: dir,
      });
      if (scanSeqRef.current !== seq) return;

      const latest = useDeployStore.getState();
      const latestSourceKey = buildSourceKey(
        latest.workingDir,
        latest.sourceRevision,
      );
      if (
        latestSourceKey !== targetSourceKey ||
        latest.config.testLevel !== "run_specified_tests"
      ) {
        return;
      }

      const scannedNames = dedupeTestClasses(classes.map((c) => c.name));
      const isNewSource = latest.lastScannedSourceKey !== targetSourceKey;
      const nextClasses =
        mode === "replace" || isNewSource
          ? scannedNames
          : reconcileLocalTestClasses(
              latest.config.testClasses,
              latest.lastScannedTestClasses,
              scannedNames,
            );
      latest.markLocalScan(targetSourceKey, scannedNames, nextClasses);
    } catch {
      // Ignore scan errors (e.g. directory temporarily inaccessible)
    } finally {
      if (scanSeqRef.current === seq) {
        setIsScanningTests(false);
      }
    }
  }, []);

  // Re-scan local working directory whenever entering Deployer, switching to
  // SpecifiedTests, or changing/re-retrieving the source package.
  useEffect(() => {
    if (activeModule !== "deployer") return;
    if (config.testLevel !== "run_specified_tests" || !workingDir) return;
    void syncLocalTests("auto");
  }, [activeModule, config.testLevel, workingDir, sourceRevision, syncLocalTests]);

  // Also detect in-place edits inside workingDir when the user returns to the window
  // (e.g. after editing files in Finder, VS Code, or a diff tool).
  useEffect(() => {
    if (
      activeModule !== "deployer" ||
      config.testLevel !== "run_specified_tests" ||
      !workingDir
    ) {
      return;
    }
    const onFocus = () => {
      void syncLocalTests("auto");
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [activeModule, config.testLevel, workingDir, syncLocalTests]);

  const filteredSearch = classSearch.filter(
    (cls) => !testOnlyFilter || cls.name.includes("Test"),
  );

  const modeOptions: [DeployMode, string][] = [
    ["deploy", t("deployer.modeDeploy")],
    ["validate_and_deploy", t("deployer.modeValidateDeploy")],
    ["validate_only", t("deployer.modeValidateOnly")],
  ];

  const testOptions: [TestLevel, string][] = [
    ["default", t("deployer.testDefault")],
    ["no_test_run", t("deployer.testNoRun")],
    ["run_local_tests", t("deployer.testLocal")],
    ["run_specified_tests", t("deployer.testSpecified")],
  ];

  return (
    <div className="deployer-config-section">
      {/* Mode */}
      <div className="deployer-config-row">
        <span className="deployer-config-label">{t("deployer.mode")}</span>
        <div className="deployer-toggle-group">
          {modeOptions.map(([value, label]) => (
            <button
              key={value}
              className={`deployer-toggle-btn ${config.mode === value ? "active-green" : ""}`}
              onClick={() => setConfig({ mode: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Test Level */}
      <div className="deployer-config-row">
        <span className="deployer-config-label">{t("deployer.testLevel")}</span>
        <div className="deployer-config-col">
          <div className="deployer-toggle-group">
            {testOptions.map(([value, label]) => (
              <button
                key={value}
                className={`deployer-toggle-btn ${config.testLevel === value ? "active-blue" : ""}`}
                onClick={() => setConfig({ testLevel: value })}
              >
                {label}
              </button>
            ))}
          </div>

          {isNoTestOnProd && (
            <div className="deployer-warning-inline">
              {t("deployer.productionNoTestWarning")}
            </div>
          )}

          {/* Test class input (SpecifiedTests only) */}
          {config.testLevel === "run_specified_tests" && (
            <div className="deployer-test-input-wrap">
              <div className="deployer-test-input-row">
                <label className="deployer-test-only-toggle">
                  <input
                    type="checkbox"
                    checked={testOnlyFilter}
                    onChange={(e) => setTestOnlyFilter(e.target.checked)}
                  />
                  <span>{t("deployer.testOnlyFilter")}</span>
                </label>
                <input
                  placeholder={t("deployer.testClassPlaceholder")}
                  value={classInput}
                  onChange={(e) => handleClassInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                />
                {isSearching && (
                  <span className="deployer-searching">{t("deployer.searching")}</span>
                )}

                {filteredSearch.length > 0 && (
                  <div className="deployer-test-dropdown">
                    {filteredSearch.map((cls) => (
                      <div
                        key={cls.id || cls.name}
                        className="deployer-test-dropdown-item"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => addClass(cls.name)}
                      >
                        {cls.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="deployer-test-meta">
                <span className="deployer-test-count">
                  {t("deployer.testClassesSelected", {
                    count: config.testClasses.length,
                  })}
                </span>
                <div className="deployer-test-meta-actions">
                  <button
                    type="button"
                    className="deployer-test-meta-btn"
                    onClick={() => void syncLocalTests("replace")}
                    disabled={!workingDir || isScanningTests}
                  >
                    {isScanningTests
                      ? t("deployer.rescanningTests")
                      : t("deployer.rescanTests")}
                  </button>
                  {config.testClasses.length > 0 && (
                    <button
                      type="button"
                      className="deployer-test-meta-btn danger"
                      onClick={clearTestClasses}
                    >
                      {t("deployer.clearTests")}
                    </button>
                  )}
                </div>
              </div>

              {config.testClasses.length > 0 && (
                <div className="deployer-test-tags">
                  {config.testClasses.map((cls) => (
                    <span key={cls} className="deployer-test-tag">
                      <span className="deployer-test-tag-name" title={cls}>
                        {cls}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeTestClass(cls)}
                        aria-label={`Remove ${cls}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Deploy button */}
      <div className="deployer-config-actions">
        <button
          className={`deployer-primary-btn ${canDeploy ? "" : "disabled"}`}
          onClick={onDeploy}
          disabled={!canDeploy}
        >
          {isDeploying
            ? t("deployer.deploying")
            : config.mode === "validate_only"
              ? t("deployer.startValidate")
              : t("deployer.startDeploy")}
        </button>
      </div>
    </div>
  );
}
