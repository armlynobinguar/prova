/**
 * useprova: runs an app against Prova's scenarios, one fresh mock anchor per
 * scenario, and gives each scenario a verdict with the evidence behind it.
 */
export {
  demoApp,
  refusals,
  runApp,
  scenarioIds,
  toHtml,
  toJson,
  toJunit,
  toMarkdown,
  totals,
  verifySigned,
} from '@prova/runner';
export type {
  AppUnderTest,
  DemoOptions,
  Evidence,
  Note,
  RunContext,
  ReportSignature,
  RunReport,
  ScenarioResult,
  SuiteOptions,
  Verdict,
  Verification,
} from '@prova/runner';
