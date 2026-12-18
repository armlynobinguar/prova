import { describe, expect, it } from 'vitest';
import { dataAt, Refusal } from '../src/data.ts';

/** A fetch that answers from a map of paths, and keeps what it was asked. */
function server(answers: Record<string, [status: number, body: unknown]>) {
  const asked: { path: string; init?: RequestInit | undefined }[] = [];
  const ask = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input);
    asked.push({ path, init });
    const [status, body] = answers[path] ?? [404, { error: 'No such run' }];
    if (status === 204) return new Response(null, { status });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { data: dataAt('/runs/data/', ask), asked };
}

describe('dataAt', () => {
  it('reads under its base, so it works in a folder too', async () => {
    const { data, asked } = server({ '/runs/data/runs.json': [200, { runs: [], unreadable: 0 }] });
    expect(await data.runs()).toEqual({ runs: [], unreadable: 0 });
    expect(asked[0]!.path).toBe('/runs/data/runs.json');
    expect(data.report('r1')).toEqual({ html: '/runs/data/runs/r1.html', json: '/runs/data/runs/r1.json' });
  });

  it('gives null for a run that isn’t there', async () => {
    expect(await server({}).data.run('gone')).toBeNull();
  });

  it('asks for every scenario, or only some', async () => {
    const { data, asked } = server({ '/runs/data/runs': [202, { state: 'running' }] });
    await data.start(null);
    await data.start(['sep31.refund']);
    expect(asked.map((a) => a.init?.body)).toEqual(['{}', '{"only":["sep31.refund"]}']);
  });

  it('passes on the server’s reason when it says no', async () => {
    const { data } = server({
      '/runs/data/runs': [409, { error: 'A run is already going' }],
      '/runs/data/status.json': [502, '<html>'],
    });
    await expect(data.start(null)).rejects.toThrow(new Refusal('A run is already going'));
    await expect(data.status()).rejects.toThrow('The dashboard answered 502');
  });

  it('saves settings and scenarios, and lists what was wrong', async () => {
    const { data, asked } = server({
      '/runs/data/settings': [400, { error: 'The settings don’t hold', problems: ['a', 'b'] }],
      '/runs/data/scenarios/custom.x': [200, { id: 'custom.x' }],
      '/runs/data/scenarios/check': [200, { ok: false, problems: ['code must be one of S1'] }],
    });
    const refused = await data.saveSettings({ PROVA_X: '1' }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(Refusal);
    expect((refused as Refusal).problems).toEqual(['a', 'b']);
    expect(await data.saveScenario({ id: 'custom.x' })).toEqual({ id: 'custom.x' });
    expect(asked[1]!.init?.method).toBe('PUT');
    expect(await data.checkScenario({})).toEqual(['code must be one of S1']);
  });

  it('deletes a scenario, and finds no checker in the sample', async () => {
    const { data, asked } = server({ '/runs/data/scenarios/custom.x': [204, ''] });
    await data.deleteScenario('custom.x');
    expect(asked[0]!.init?.method).toBe('DELETE');
    expect(await data.callbackKey()).toBeNull();
  });
});
