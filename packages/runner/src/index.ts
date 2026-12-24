/**
 * @prova/runner: runs an app against Prova's scenarios, one fresh mock anchor
 * per scenario, and gives each scenario a verdict with the evidence behind it.
 */
export type {
  AppUnderTest,
  CheckResult,
  DeliveredCallback,
  Evidence,
  Note,
  RunContext,
  RunReport,
  ScenarioResult,
  Verdict,
} from './types.ts';
export { runApp, scenarioIds, type SuiteOptions } from './suite.ts';
export { runScenario, type RunOptions, type ScenarioRun } from './run.ts';
export { CHECKS, checkFor, type Check } from './checks/index.ts';
export { demoApp, type DemoOptions } from './demo/app.ts';
export { originOf } from './runs/origin.ts';
export { DEFAULT_RUNS_DIR, RunStore } from './runs/store.ts';
export { summarize, type RunOrigin, type RunSummary, type StoredRun } from './runs/types.ts';
export { toHtml } from './report/html.ts';
export { toJson } from './report/json.ts';
export { toJunit } from './report/junit.ts';
export { toMarkdown } from './report/markdown.ts';
export { refusals, resultLine, totals } from './report/text.ts';
export { PROVA_DIR } from './setup/files.ts';
export { checkSettings, SETTINGS, type Settings, type SettingSpec } from './setup/settings.ts';
export { SettingsError, SettingsStore } from './setup/settings-store.ts';
export {
  checkScenario,
  coreCatalog,
  leverDefaults,
  YOUR_GROUP,
  type CustomScenario,
} from './setup/scenario.ts';
export { ScenarioError, ScenarioStore, type BrokenScenario } from './setup/scenario-store.ts';
export { runProbes, type ProbeOptions } from './probe/run.ts';
export { PROBES, probeIds } from './probe/probes/index.ts';
export {
  isProbeReport,
  type Probe,
  type ProbeInfo,
  type ProbeReport,
  type Unchecked,
} from './probe/types.ts';
export { probeHtml } from './probe/html.ts';
export { probeJunit, probeMarkdown, probeTotals } from './probe/report.ts';
export { canonical, digestOf } from './sign/canonical.ts';
export { REPORT_SECRET, reportKey, type ReportKey } from './sign/keys.ts';
export {
  SCHEME,
  signBody,
  verifySigned,
  withSignature,
  type ReportSignature,
  type Verification,
} from './sign/signature.ts';
