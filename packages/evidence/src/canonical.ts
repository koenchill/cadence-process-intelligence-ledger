/** RFC 8785 JSON Canonicalization Scheme, using ECMAScript JSON.stringify for primitives. */
export function canonicalize(value: unknown): string {
  return serialize(value);
}

function serialize(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("non-finite numbers cannot be canonicalized");
    const text = JSON.stringify(value === 0 ? 0 : value);
    if (text === undefined) throw new TypeError("number cannot be canonicalized");
    return text;
  }
  if (typeof value === "string") {
    if (!value.isWellFormed()) throw new TypeError("lone surrogates cannot be canonicalized");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => serialize(item)).join(",")}]`;
  if (typeof value === "object") {
    if (!isPlainObject(value)) throw new TypeError("only plain objects can be canonicalized");
    const properties = Object.keys(value)
      .sort()
      .map((key) => {
        const property = value[key];
        if (property === undefined) throw new TypeError(`property ${key} is undefined`);
        return `${JSON.stringify(key)}:${serialize(property)}`;
      });
    return `{${properties.join(",")}}`;
  }
  throw new TypeError("value cannot be canonicalized");
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
