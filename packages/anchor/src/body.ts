/** A request body flattened to fields. Files only arrive through multipart/form-data. */
export type BodyFields = Record<string, string | File>;

export type BodyResult = { ok: true; fields: BodyFields } | { ok: false; error: string };

/**
 * Reads a JSON, form-encoded or multipart body into one shape, as SEP-10, SEP-12
 * and SEP-38 all accept more than one encoding. JSON numbers and booleans become
 * strings; nested values are refused. An empty body is an empty set of fields.
 */
export async function readBody(req: Request): Promise<BodyResult> {
  const type = req.headers.get('content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) {
    try {
      const form = await req.formData();
      const fields: BodyFields = {};
      for (const [key, value] of form) fields[key] = value;
      return { ok: true, fields };
    } catch {
      return { ok: false, error: 'The request body is not valid form data' };
    }
  }

  const text = await req.text();
  if (text.trim() === '') return { ok: true, fields: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The request body is not valid JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'The request body must be a JSON object' };
  }
  const fields: BodyFields = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'object') return { ok: false, error: `${key} must be a string` };
    fields[key] = String(value);
  }
  return { ok: true, fields };
}

/** A string field, or undefined when it is missing, empty or a file. */
export function text(fields: BodyFields, key: string): string | undefined {
  const value = fields[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}
