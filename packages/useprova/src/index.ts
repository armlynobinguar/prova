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
} from '@prova/runner';
export type {
  AppUnderTest,
  DemoOptions,
  Evidence,
  Note,
  RunContext,
  RunReport,
  ScenarioResult,
  SuiteOptions,
  Verdict,
} from '@prova/runner';
