import type { Template } from "@huggingface/jinja";

/** Loose view of the @huggingface/jinja AST: every node has a `type` and child fields. */
type Node = { type: string; [key: string]: unknown };

/** Inputs every runtime passes; they are the conversation, not settings. */
export const CONVERSATION_INPUTS = new Set([
  "messages", "tools", "documents", "add_generation_prompt", "bos_token", "eos_token",
]);

const BUILTINS = new Set([
  "true", "false", "none", "True", "False", "None", "loop", "namespace", "range", "dict",
  "raise_exception", "strftime_now", "caller", "varargs", "kwargs", "self", "super",
]);

export interface StringList {
  /** Variable the list is assigned to, if any (e.g. `reason_mods`). */
  name: string | null;
  values: string[];
  kind: "list" | "dict-keys";
}

export interface Constant {
  name: string;
  value: string | number;
  valueKind: "string" | "number";
}

export interface ScanResult {
  /** Names the template reads but never sets for itself: candidate settings. */
  freeVariables: string[];
  /** Names checked with `is defined` / `is undefined` or given a `default(...)`. */
  definedChecks: string[];
  /** String values a variable is compared against (`x == 'low'`, `x in [...]`). */
  comparedValues: Map<string, Set<string>>;
  /** Variables used as booleans (`if x`, `not x`, `x is true`). */
  booleanUse: Set<string>;
  /** Variables compared with numbers or used with `int`/`float`. */
  numberUse: Set<string>;
  stringLists: StringList[];
  /** Variables used as lists (`for x in name`, `'a' in name`) and the values checked against them. */
  listUse: Map<string, Set<string>>;
  /** Variables set from computed values (e.g. read from messages): internal, not settings. */
  computedAssigned: Set<string>;
  /** Top-level `{% set name = literal %}` statements. */
  constants: Constant[];
  macros: string[];
}

function isNode(v: unknown): v is Node {
  return typeof v === "object" && v !== null && typeof (v as Node).type === "string";
}

function ident(n: unknown): string | null {
  return isNode(n) && n.type === "Identifier" ? (n.value as string) : null;
}

function stringLiteral(n: unknown): string | null {
  return isNode(n) && n.type === "StringLiteral" ? (n.value as string) : null;
}

export function scanTemplate(template: Template): ScanResult {
  const used = new Set<string>();
  const assigned = new Set<string>();
  const definedChecks = new Set<string>();
  const comparedValues = new Map<string, Set<string>>();
  const booleanUse = new Set<string>();
  const numberUse = new Set<string>();
  const stringLists: StringList[] = [];
  const constants: Constant[] = [];
  const macros: string[] = [];
  const namedLists = new Map<string, string[]>();
  const listUse = new Map<string, Set<string>>();
  const computedAssigned = new Set<string>();
  const addListUse = (name: string, value?: string) => {
    if (!listUse.has(name)) listUse.set(name, new Set());
    if (value !== undefined) listUse.get(name)!.add(value);
  };
  const mentions = (n: unknown, name: string): boolean => {
    if (Array.isArray(n)) return n.some((c) => mentions(c, name));
    if (n instanceof Map) return [...n].some(([k, v]) => mentions(k, name) || mentions(v, name));
    if (!isNode(n)) return false;
    if (n.type === "Identifier") return n.value === name;
    return Object.entries(n).some(([k, v]) => k !== "type" && mentions(v, name));
  };
  const isPlainValue = (n: unknown): boolean =>
    isNode(n) && (n.type === "StringLiteral" || n.type === "IntegerLiteral" || n.type === "FloatLiteral" ||
      (n.type === "Identifier" && ["true", "false", "none", "True", "False", "None"].includes(n.value as string)));
  const inNamedList: Array<[string, string]> = [];

  const addCompared = (name: string, values: string[]) => {
    if (!comparedValues.has(name)) comparedValues.set(name, new Set());
    for (const v of values) comparedValues.get(name)!.add(v);
  };

  const locals = new Set<string>();
  const assign = (target: unknown, local = false) => {
    const id = ident(target);
    if (id) {
      assigned.add(id);
      if (local) locals.add(id);
    } else if (isNode(target) && target.type === "TupleLiteral") for (const t of target.value as unknown[]) assign(t, local);
  };

  const stringValues = (n: unknown): string[] | null => {
    if (!isNode(n) || (n.type !== "ArrayLiteral" && n.type !== "TupleLiteral")) return null;
    const items = (n.value as unknown[]).map(stringLiteral);
    return items.length >= 2 && items.every((x) => x !== null) ? (items as string[]) : null;
  };

  const markBool = (n: unknown) => {
    const id = ident(n);
    if (id) booleanUse.add(id);
  };

  function visit(n: unknown, ctx: { assignTo?: string | null } = {}): void {
    if (Array.isArray(n)) {
      for (const c of n) visit(c);
      return;
    }
    if (!isNode(n)) return;
    switch (n.type) {
      case "Identifier":
        used.add(n.value as string);
        return;
      case "Set": {
        const target = ident(n.assignee);
        if (target && n.value && !isPlainValue(n.value) && !mentions(n.value, target)) computedAssigned.add(target);
        assign(n.assignee);
        if (!ident(n.assignee)) visit(n.assignee);
        visit(n.value, { assignTo: ident(n.assignee) });
        visit(n.body);
        return;
      }
      case "For":
        if (ident(n.iterable)) addListUse(ident(n.iterable)!);
        assign(n.loopvar, true);
        visit(n.iterable);
        visit(n.body);
        visit(n.defaultBlock);
        return;
      case "Macro": {
        const name = ident(n.name);
        if (name) {
          macros.push(name);
          assigned.add(name);
        }
        for (const a of n.args as Node[]) {
          if (a.type === "KeywordArgumentExpression") {
            assign(a.key, true);
            visit(a.value);
          } else assign(a, true);
        }
        visit(n.body);
        return;
      }
      case "CallStatement":
        for (const a of (n.callerArgs as Node[] | null) ?? []) assign(a.type === "KeywordArgumentExpression" ? a.key : a, true);
        visit(n.call);
        visit(n.body);
        return;
      case "MemberExpression":
        visit(n.object);
        if (n.computed) visit(n.property);
        return;
      case "KeywordArgumentExpression":
        visit(n.value);
        return;
      case "FilterExpression": {
        visit(n.operand);
        const f = n.filter as Node;
        const fname = ident(f) ?? (f.type === "CallExpression" ? ident(f.callee) : null);
        const operand = ident(n.operand);
        if (operand && fname === "default") definedChecks.add(operand);
        if (operand && (fname === "int" || fname === "float")) numberUse.add(operand);
        if (f.type === "CallExpression") visit(f.args);
        return;
      }
      case "TestExpression": {
        const operand = ident(n.operand);
        const test = ident(n.test);
        if (operand && (test === "defined" || test === "undefined")) definedChecks.add(operand);
        if (operand && (test === "true" || test === "false" || test === "sameas")) booleanUse.add(operand);
        if (operand && (test === "number" || test === "integer")) numberUse.add(operand);
        visit(n.operand);
        return;
      }
      case "If":
        markBool(n.test);
        visit(n.test);
        visit(n.body);
        visit(n.alternate);
        return;
      case "Ternary":
        markBool(n.condition);
        visit(n.condition);
        visit(n.trueExpr);
        visit(n.falseExpr);
        return;
      case "UnaryExpression":
        if ((n.operator as { value: string }).value === "not") markBool(n.argument);
        visit(n.argument);
        return;
      case "BinaryExpression": {
        const op = (n.operator as { value: string }).value;
        const l = ident(n.left);
        const r = ident(n.right);
        if (op === "and" || op === "or") {
          markBool(n.left);
          markBool(n.right);
        }
        if (op === "==" || op === "!=") {
          const ls = stringLiteral(n.left);
          const rs = stringLiteral(n.right);
          if (l && rs !== null) addCompared(l, [rs]);
          if (r && ls !== null) addCompared(r, [ls]);
          if ((l && isNode(n.right) && n.right.type === "IntegerLiteral") || (r && isNode(n.left) && n.left.type === "IntegerLiteral")) {
            numberUse.add((l ?? r)!);
          }
        }
        if (op === "<" || op === ">" || op === "<=" || op === ">=") {
          if (l) numberUse.add(l);
          if (r) numberUse.add(r);
        }
        if (op === "in" || op === "not in") {
          const list = stringValues(n.right);
          if (l && list) addCompared(l, list);
          if (l && r) inNamedList.push([l, r]);
          const lsv = stringLiteral(n.left);
          if (r && lsv !== null) addListUse(r, lsv);
        }
        visit(n.left);
        visit(n.right);
        return;
      }
      case "ArrayLiteral":
      case "TupleLiteral": {
        const values = stringValues(n);
        if (values) {
          stringLists.push({ name: ctx.assignTo ?? null, values, kind: "list" });
          if (ctx.assignTo) namedLists.set(ctx.assignTo, values);
        }
        visit(n.value);
        return;
      }
      case "ObjectLiteral": {
        const map = n.value as Map<unknown, unknown>;
        const keys = [...map.keys()].map(stringLiteral);
        if (keys.length >= 2 && keys.every((k) => k !== null)) {
          stringLists.push({ name: ctx.assignTo ?? null, values: keys as string[], kind: "dict-keys" });
          if (ctx.assignTo) namedLists.set(ctx.assignTo, keys as string[]);
        }
        for (const [k, v] of map) {
          visit(k);
          visit(v);
        }
        return;
      }
      default:
        for (const [key, value] of Object.entries(n)) {
          if (key !== "type") visit(value);
        }
    }
  }

  const program = template.parsed as unknown as Node;
  for (const stmt of program.body as Node[]) {
    if (stmt.type === "Set") {
      const name = ident(stmt.assignee);
      const v = stmt.value as Node | null;
      if (name && v && (v.type === "StringLiteral" || v.type === "IntegerLiteral" || v.type === "FloatLiteral")) {
        constants.push({ name, value: v.value as string | number, valueKind: v.type === "StringLiteral" ? "string" : "number" });
      }
    }
  }
  visit(program);

  for (const [name, list] of inNamedList) {
    const values = namedLists.get(list);
    if (values) addCompared(name, values);
  }

  const isSetting = (name: string) => !CONVERSATION_INPUTS.has(name) && !BUILTINS.has(name) && !macros.includes(name);
  const free = [...used].filter((name) => !assigned.has(name) && isSetting(name));
  const checks = [...definedChecks].filter((name) => isSetting(name) && !locals.has(name));

  return {
    freeVariables: free.sort(),
    definedChecks: checks.sort(),
    comparedValues,
    booleanUse,
    numberUse,
    stringLists,
    listUse,
    computedAssigned,
    constants,
    macros,
  };
}
