import { beforeEach, describe, expect, it } from "vitest";
import { useDeployStore } from "./store";
import {
  buildSourceKey,
  dedupeTestClasses,
  haveSameTestClasses,
  reconcileLocalTestClasses,
} from "./testClassSync";

describe("testClassSync", () => {
  it("builds stable source keys and deduplicates class names", () => {
    expect(buildSourceKey(null, 1)).toBeNull();
    expect(buildSourceKey("/tmp/pkgA", 2)).toBe("/tmp/pkgA::2");
    expect(dedupeTestClasses([" FooTest ", "", "BarTest", "FooTest"])).toEqual([
      "FooTest",
      "BarTest",
    ]);
    expect(haveSameTestClasses(["A", "B"], ["B", "A"])).toBe(true);
    expect(haveSameTestClasses(["A", "B"], ["A", "C"])).toBe(false);
  });

  it("adopts nextScanned when there is no previous scan baseline", () => {
    expect(reconcileLocalTestClasses([], null, ["ATest", "BTest"])).toEqual([
      "ATest",
      "BTest",
    ]);
  });

  it("preserves manual edits when local files on disk did not change", () => {
    // User removed BTest and manually added OrgOnlyTest from org search
    const current = ["ATest", "OrgOnlyTest"];
    const prevScanned = ["ATest", "BTest"];
    const nextScanned = ["BTest", "ATest"];

    expect(reconcileLocalTestClasses(current, prevScanned, nextScanned)).toBe(
      current,
    );
  });

  it("applies additions and removals when local files change on disk", () => {
    // User removed BTest and added OrgOnlyTest; on disk ATest was removed and CTest was added
    const current = ["ATest", "OrgOnlyTest"];
    const prevScanned = ["ATest", "BTest"];
    const nextScanned = ["BTest", "CTest"];

    expect(reconcileLocalTestClasses(current, prevScanned, nextScanned)).toEqual(
      ["OrgOnlyTest", "CTest"],
    );
  });

  it("replaces all classes when the package contents are completely swapped in place", () => {
    const current = ["Old1Test", "Old2Test"];
    const prevScanned = ["Old1Test", "Old2Test"];
    const nextScanned = ["New1Test", "New2Test"];

    expect(reconcileLocalTestClasses(current, prevScanned, nextScanned)).toEqual(
      ["New1Test", "New2Test"],
    );
  });

  it("does not re-populate cleared classes when disk files are unchanged", () => {
    const current: string[] = [];
    const prevScanned = ["ATest", "BTest"];
    const nextScanned = ["ATest", "BTest"];

    expect(reconcileLocalTestClasses(current, prevScanned, nextScanned)).toEqual(
      [],
    );
  });
});

describe("useDeployStore workingDir and testClasses lifecycle", () => {
  beforeEach(() => {
    useDeployStore.setState({
      workingDir: null,
      sourceRevision: 0,
      lastScannedSourceKey: null,
      lastScannedTestClasses: null,
      referenceDir: null,
      targetOrgId: null,
      config: {
        mode: "deploy",
        testLevel: "run_specified_tests",
        testClasses: [],
      },
    });
  });

  it("clears stale test classes and bumps sourceRevision when switching workingDir", () => {
    const store = useDeployStore.getState();
    store.setWorkingDir("/tmp/pkgA");
    const rev1 = useDeployStore.getState().sourceRevision;
    const key1 = buildSourceKey("/tmp/pkgA", rev1)!;

    useDeployStore.getState().markLocalScan(key1, ["ATest"], ["ATest"]);
    useDeployStore.getState().setReferenceDir("/tmp/refA");

    expect(useDeployStore.getState().config.testClasses).toEqual(["ATest"]);

    useDeployStore.getState().setWorkingDir("/tmp/pkgB");
    const afterSwitch = useDeployStore.getState();
    expect(afterSwitch.workingDir).toBe("/tmp/pkgB");
    expect(afterSwitch.sourceRevision).toBe(rev1 + 1);
    expect(afterSwitch.config.testClasses).toEqual([]);
    expect(afterSwitch.lastScannedSourceKey).toBeNull();
    expect(afterSwitch.lastScannedTestClasses).toBeNull();
    expect(afterSwitch.referenceDir).toBeNull();
  });

  it("bumps sourceRevision and clears stale classes when re-selecting the same workingDir", () => {
    useDeployStore.getState().setWorkingDir("/tmp/pkgA");
    const rev1 = useDeployStore.getState().sourceRevision;
    const key1 = buildSourceKey("/tmp/pkgA", rev1)!;
    useDeployStore.getState().markLocalScan(key1, ["ATest"], ["ATest"]);

    // Re-retrieve into the exact same folder
    useDeployStore.getState().setWorkingDir("/tmp/pkgA");
    const afterReRetrieve = useDeployStore.getState();
    expect(afterReRetrieve.sourceRevision).toBe(rev1 + 1);
    expect(afterReRetrieve.config.testClasses).toEqual([]);
    expect(afterReRetrieve.lastScannedSourceKey).toBeNull();
    expect(afterReRetrieve.lastScannedTestClasses).toBeNull();
  });

  it("preserves lastScannedTestClasses when user manually clears selected classes", () => {
    useDeployStore.getState().setWorkingDir("/tmp/pkgA");
    const rev = useDeployStore.getState().sourceRevision;
    const key = buildSourceKey("/tmp/pkgA", rev)!;
    useDeployStore.getState().markLocalScan(key, ["ATest", "BTest"], ["ATest", "BTest"]);

    useDeployStore.getState().clearTestClasses();
    const state = useDeployStore.getState();
    expect(state.config.testClasses).toEqual([]);
    expect(state.lastScannedSourceKey).toBe(key);
    expect(state.lastScannedTestClasses).toEqual(["ATest", "BTest"]);
  });
});
