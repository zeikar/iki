import { describe, expect, it } from "vitest";
import {
  IKI_FORMAT_VERSION,
  IKI_GENERATOR_LABEL_MAX,
  IkiFormatError,
  loadIkiModel,
  parseIkiGenerator,
  parseIkiMeta,
  parseIkiModel,
  partWarps2d,
} from "@ikijs/format";

/** A minimal model that exercises every required field plus one binding. */
function validModel() {
  return {
    version: IKI_FORMAT_VERSION,
    name: "test",
    canvas: { width: 100, height: 100 },
    parameters: [{ id: "ParamA", name: "A", min: -1, max: 1, default: 0 }],
    parts: [
      {
        id: "part1",
        color: [1, 0, 0, 1],
        width: 10,
        height: 20,
        transform: {
          x: 1,
          y: 2,
          rotation: 30,
          scaleX: 1,
          scaleY: 1,
          opacity: 0.5,
        },
        order: 0,
        bindings: [
          { parameter: "ParamA", channel: "translateX", from: 0, to: 5 },
        ],
      },
    ],
  };
}

describe("parseIkiModel — happy path", () => {
  it("normalizes a fully-specified model", () => {
    const model = parseIkiModel(validModel());
    expect(model.version).toBe(IKI_FORMAT_VERSION);
    expect(model.name).toBe("test");
    expect(model.canvas).toEqual({ width: 100, height: 100 });
    expect(model.parameters).toHaveLength(1);
    expect(model.parts[0].bindings).toHaveLength(1);
    expect(model.parts[0].color).toEqual([1, 0, 0, 1]);
  });

  it("accepts omitted optional fields (parameter name, transform extras, bindings)", () => {
    const input = validModel();
    delete (input.parameters[0] as Record<string, unknown>).name;
    input.parts[0].transform = { x: 0, y: 0 } as never;
    delete (input.parts[0] as Record<string, unknown>).bindings;

    const model = parseIkiModel(input);
    expect(model.parameters[0].name).toBeUndefined();
    expect(model.parts[0].transform.rotation).toBeUndefined();
    expect(model.parts[0].transform.opacity).toBeUndefined();
    expect(model.parts[0].bindings).toBeUndefined();
  });
});

describe("requires", () => {
  it("refuses a model that needs a feature this version does not know, before any other fault", () => {
    const needs = { ...validModel(), requires: ["jelly"] };
    const message =
      'requires[0] "jelly" is a feature this version of Iki does not know; update @ikijs/format and @ikijs/engine to open this model';
    expect(() => parseIkiModel(needs)).toThrow(new IkiFormatError(message));
    expect(() => parseIkiModel({ ...needs, deformers: "jelly" })).toThrow(
      new IkiFormatError(message),
    );
  });

  it.each([
    ["not a list", "jelly", "requires must be an array"],
    ["a name that is no string", [1], "requires[0]"],
    ["a blank name", [" "], "requires[0]"],
  ])("refuses %s", (_, requires, message) => {
    expect(() => parseIkiModel({ ...validModel(), requires })).toThrow(message);
  });

  it("opens a model that needs none, and adds no key to one that says nothing", () => {
    expect(parseIkiModel({ ...validModel(), requires: [] }).requires).toEqual(
      [],
    );
    expect(parseIkiModel(validModel())).not.toHaveProperty("requires");
  });
});

describe("generator", () => {
  it("keeps a model's generator, the optional labels only where given, and drops other keys", () => {
    const tool = "@ikijs/mcp@0.39.0";
    expect(
      parseIkiModel({ ...validModel(), generator: { tool } }).generator,
    ).toEqual({ tool });
    const full = {
      tool,
      rigger: "@ikijs/editor@0.36.0",
      plugin: "iki@0.59.4",
      models: { layers: "gemini-nano-banana-3", agent: "claude-opus-5-6" },
    };
    const parsed = parseIkiModel({
      ...validModel(),
      generator: { ...full, when: "today" },
    });
    expect(parsed.generator).toEqual(full);
    // Written back where a reader looks first, after the name.
    expect(Object.keys(parsed).slice(0, 3)).toEqual([
      "version",
      "name",
      "generator",
    ]);
    expect(parseIkiModel(validModel())).not.toHaveProperty("generator");
  });

  it.each([
    ["a string", "@ikijs/mcp", "generator must be an object"],
    ["no tool", { rigger: "x" }, "generator.tool must be a non-empty string"],
    [
      "an empty plugin",
      { tool: "x", plugin: "" },
      "generator.plugin must be a non-empty string",
    ],
    [
      "a rigger that is not a string",
      { tool: "x", rigger: 3 },
      "generator.rigger must be a non-empty string",
    ],
    [
      "a label over the limit",
      { tool: "x".repeat(IKI_GENERATOR_LABEL_MAX + 1) },
      `generator.tool must be at most ${IKI_GENERATOR_LABEL_MAX} characters`,
    ],
    [
      "a label with a newline",
      { tool: "x\ny" },
      "generator.tool must not contain a control character",
    ],
    [
      "a label with a direction override",
      { tool: "x", plugin: "iki\u202e@1" },
      "generator.plugin must not contain a control character",
    ],
    ["a label of spaces", { tool: "  " }, "generator.tool must not be blank"],
    [
      "models that are not an object",
      { tool: "x", models: "gemini" },
      "generator.models must be an object",
    ],
    [
      "a blank model",
      { tool: "x", models: { agent: " " } },
      "generator.models.agent must not be blank",
    ],
  ])("refuses %s", (_name, generator, message) => {
    expect(() => parseIkiModel({ ...validModel(), generator })).toThrow(
      new IkiFormatError(message),
    );
  });

  it("validates one on its own under the path it is given", () => {
    expect(parseIkiGenerator({ tool: "a@1" })).toEqual({ tool: "a@1" });
    expect(() => parseIkiGenerator({ tool: "" }, "IKI_PLUGIN")).toThrow(
      "IKI_PLUGIN.tool must be a non-empty string",
    );
  });
});

describe("meta", () => {
  it("keeps what the owner said, after the generator, and drops other keys", () => {
    const meta = {
      author: "Someone",
      license: "CC-BY-4.0",
      source: "https://example.com/a?b=1",
      created: "2028-02-29",
    };
    const parsed = parseIkiModel({
      ...validModel(),
      generator: { tool: "a@1" },
      meta: { ...meta, mood: "good" },
    });
    expect(parsed.meta).toEqual(meta);
    expect(Object.keys(parsed).slice(2, 4)).toEqual(["generator", "meta"]);
    expect(parseIkiModel(validModel())).not.toHaveProperty("meta");
    expect(parseIkiMeta({})).toEqual({});
  });

  it.each([
    ["a string", "me", "meta must be an object"],
    ["a blank author", { author: " " }, "meta.author must not be blank"],
    [
      "a license over the limit",
      { license: "x".repeat(IKI_GENERATOR_LABEL_MAX + 1) },
      `meta.license must be at most ${IKI_GENERATOR_LABEL_MAX} characters`,
    ],
    ...[
      ["a source of another scheme", "javascript:alert(1)"],
      ["a source with no host", "https:///"],
      ["a source the URL parser throws on", 'https://"><img/src=x>'],
      ["a source with a password", "https://user:pw@example.com"],
    ].map(([name, source]) => [
      name,
      { source },
      "meta.source must be an http or https address, with no user name or password",
    ]),
    [
      "a day no calendar has",
      { created: "2026-02-30" },
      "meta.created must be a date, YYYY-MM-DD",
    ],
    [
      "a time with the day",
      { created: "2026-12-31T00:00:00Z" },
      "meta.created must be a date, YYYY-MM-DD",
    ],
  ] as [string, unknown, string][])("refuses %s", (_name, meta, message) => {
    expect(() => parseIkiModel({ ...validModel(), meta })).toThrow(
      new IkiFormatError(message),
    );
  });
});

describe("parseIkiModel — top-level errors", () => {
  it("rejects non-object input", () => {
    expect(() => parseIkiModel(42)).toThrow(IkiFormatError);
    expect(() => parseIkiModel(null)).toThrow(/model must be an object/);
    expect(() => parseIkiModel([])).toThrow(/model must be an object/);
  });

  it("rejects a non-number version", () => {
    const input = { ...validModel(), version: "1" };
    expect(() => parseIkiModel(input)).toThrow(
      /version must be a finite number/,
    );
  });

  it("rejects an unsupported version", () => {
    const input = { ...validModel(), version: IKI_FORMAT_VERSION + 1 };
    expect(() => parseIkiModel(input)).toThrow(/unsupported version/);
  });

  it("rejects a missing or empty name", () => {
    const input = { ...validModel(), name: "" };
    expect(() => parseIkiModel(input)).toThrow(
      /name must be a non-empty string/,
    );
  });

  it("rejects a non-object canvas", () => {
    const input = { ...validModel(), canvas: null };
    expect(() => parseIkiModel(input)).toThrow(/canvas must be an object/);
  });

  it("rejects a non-number canvas dimension", () => {
    const input = validModel();
    (input.canvas as Record<string, unknown>).width = "wide";
    expect(() => parseIkiModel(input)).toThrow(
      /canvas.width must be a finite number/,
    );
  });

  // A zero or negative canvas has no renderable meaning: the engine fits the
  // model by dividing through these, so zero yields a blank frame and a
  // negative one silently mirrors the whole character.
  it.each([
    ["width", 0],
    ["width", -100],
    ["height", 0],
    ["height", -100],
  ])("rejects canvas.%s = %d", (field, value) => {
    const input = validModel();
    (input.canvas as Record<string, unknown>)[field] = value;
    expect(() => parseIkiModel(input)).toThrow(
      new RegExp(`canvas\\.${field} must be > 0`),
    );
  });

  it("rejects non-array parameters and parts", () => {
    expect(() => parseIkiModel({ ...validModel(), parameters: {} })).toThrow(
      /parameters must be an array/,
    );
    expect(() => parseIkiModel({ ...validModel(), parts: {} })).toThrow(
      /parts must be an array/,
    );
  });

  it("rejects duplicate parameter ids", () => {
    const input = validModel();
    input.parameters.push({
      id: "ParamA",
      name: "dup",
      min: 0,
      max: 1,
      default: 0,
    });
    expect(() => parseIkiModel(input)).toThrow(
      /duplicate parameter id "ParamA"/,
    );
  });
});

describe("parseParameter errors", () => {
  it("rejects a non-object parameter", () => {
    const input = validModel();
    (input.parameters as unknown[])[0] = 5;
    expect(() => parseIkiModel(input)).toThrow(
      /parameters\[0\] must be an object/,
    );
  });

  it("rejects a missing id and non-number range fields", () => {
    const idless = validModel();
    delete (idless.parameters[0] as Record<string, unknown>).id;
    expect(() => parseIkiModel(idless)).toThrow(/parameters\[0\].id/);

    const badMin = validModel();
    (badMin.parameters[0] as Record<string, unknown>).min = "0";
    expect(() => parseIkiModel(badMin)).toThrow(
      /parameters\[0\].min must be a finite number/,
    );
  });
});

describe("parseColor errors", () => {
  it("rejects a non-array or wrong-length color", () => {
    const notArray = validModel();
    (notArray.parts[0] as Record<string, unknown>).color = "red";
    expect(() => parseIkiModel(notArray)).toThrow(
      /color must be an array of 4 numbers/,
    );

    const tooShort = validModel();
    (tooShort.parts[0] as Record<string, unknown>).color = [1, 0, 0];
    expect(() => parseIkiModel(tooShort)).toThrow(
      /color must be an array of 4 numbers/,
    );
  });

  it("rejects channels outside 0..1 or non-finite", () => {
    const high = validModel();
    high.parts[0].color = [1, 0, 0, 2];
    expect(() => parseIkiModel(high)).toThrow(
      /color\[3\] must be a number in 0\.\.1/,
    );

    const low = validModel();
    low.parts[0].color = [-0.1, 0, 0, 1];
    expect(() => parseIkiModel(low)).toThrow(
      /color\[0\] must be a number in 0\.\.1/,
    );

    const nan = validModel();
    nan.parts[0].color = [Number.NaN, 0, 0, 1] as never;
    expect(() => parseIkiModel(nan)).toThrow(
      /color\[0\] must be a number in 0\.\.1/,
    );
  });
});

describe("parseBinding errors", () => {
  it("rejects an invalid transform channel", () => {
    const input = validModel();
    input.parts[0].bindings[0].channel = "skew" as never;
    expect(() => parseIkiModel(input)).toThrow(/channel must be one of/);
  });

  it("rejects a binding to an undeclared parameter", () => {
    const input = validModel();
    input.parts[0].bindings[0].parameter = "ParamMissing";
    expect(() => parseIkiModel(input)).toThrow(
      /"ParamMissing" is not a declared parameter/,
    );
  });

  it("rejects non-number from/to and a non-object binding", () => {
    const badFrom = validModel();
    (badFrom.parts[0].bindings[0] as Record<string, unknown>).from = "0";
    expect(() => parseIkiModel(badFrom)).toThrow(
      /bindings\[0\].from must be a finite number/,
    );

    const notObject = validModel();
    (notObject.parts[0].bindings as unknown[])[0] = null;
    expect(() => parseIkiModel(notObject)).toThrow(
      /bindings\[0\] must be an object/,
    );
  });
});

describe("parsePart errors", () => {
  it("rejects a non-object part", () => {
    const input = validModel();
    (input.parts as unknown[])[0] = 1;
    expect(() => parseIkiModel(input)).toThrow(/parts\[0\] must be an object/);
  });

  it("rejects a non-object transform and non-array bindings", () => {
    const badTransform = validModel();
    (badTransform.parts[0] as Record<string, unknown>).transform = null;
    expect(() => parseIkiModel(badTransform)).toThrow(
      /transform must be an object/,
    );

    const badBindings = validModel();
    (badBindings.parts[0] as Record<string, unknown>).bindings = {};
    expect(() => parseIkiModel(badBindings)).toThrow(
      /bindings must be an array/,
    );
  });

  it("rejects a non-number order", () => {
    const input = validModel();
    (input.parts[0] as Record<string, unknown>).order = "0";
    expect(() => parseIkiModel(input)).toThrow(/order must be a finite number/);
  });
});

describe("textures — happy path", () => {
  it("(a) accepts a model with textures array and a textured part", () => {
    const input = {
      ...validModel(),
      textures: [{ source: "data:image/png;base64,abc" }],
      parts: [
        {
          ...validModel().parts[0],
          texture: { index: 0, uv: { x: 0, y: 0, width: 0.5, height: 0.5 } },
        },
      ],
    };
    const model = parseIkiModel(input);
    expect(model.textures).toHaveLength(1);
    expect(model.textures![0].source).toBe("data:image/png;base64,abc");
    expect(model.parts[0].texture).toEqual({
      index: 0,
      uv: { x: 0, y: 0, width: 0.5, height: 0.5 },
    });
  });

  it("(f) back-compat: existing color-only model with no textures/texture still validates", () => {
    const model = parseIkiModel(validModel());
    expect(model.textures).toBeUndefined();
    expect(model.parts[0].texture).toBeUndefined();
  });
});

describe("textures — top-level errors", () => {
  it("rejects textures as non-array", () => {
    const input = { ...validModel(), textures: { source: "x" } };
    expect(() => parseIkiModel(input)).toThrow(/textures must be an array/);
  });

  it("(e) rejects an empty source string", () => {
    const input = { ...validModel(), textures: [{ source: "" }] };
    expect(() => parseIkiModel(input)).toThrow(
      /textures\[0\].source must be a non-empty string/,
    );
  });

  it("(e2) rejects a non-data: URI source (e.g. a plain filename)", () => {
    const input = { ...validModel(), textures: [{ source: "face.png" }] };
    expect(() => parseIkiModel(input)).toThrow(
      /textures\[0\].source must be a data:image\/ URI \(external sources are not supported yet\)/,
    );
  });

  it("(e3) rejects a data: URI that is not an image (e.g. data:text/plain)", () => {
    const input = {
      ...validModel(),
      textures: [{ source: "data:text/plain,hi" }],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /textures\[0\].source must be a data:image\/ URI \(external sources are not supported yet\)/,
    );
  });
});

describe("part.texture errors", () => {
  function modelWithTexture(
    textureOverride: Record<string, unknown>,
    texturesCount = 1,
  ) {
    return {
      ...validModel(),
      textures: Array.from({ length: texturesCount }, (_, i) => ({
        source: `data:image/png;base64,${i}`,
      })),
      parts: [
        {
          ...validModel().parts[0],
          texture: textureOverride,
        },
      ],
    };
  }

  it("(b) rejects part.texture.index out of range (>= count)", () => {
    const input = modelWithTexture(
      { index: 1, uv: { x: 0, y: 0, width: 0.5, height: 0.5 } },
      1,
    );
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.index 1 is not a declared texture/,
    );
  });

  it("(b) rejects part.texture.index when negative", () => {
    const input = modelWithTexture(
      { index: -1, uv: { x: 0, y: 0, width: 0.5, height: 0.5 } },
      1,
    );
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.index -1 is not a declared texture/,
    );
  });

  it("(b) rejects part.texture.index when non-integer", () => {
    const input = modelWithTexture(
      { index: 0.5, uv: { x: 0, y: 0, width: 0.5, height: 0.5 } },
      1,
    );
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.index 0\.5 is not a declared texture/,
    );
  });

  it("(b) rejects part.texture.index when textures is absent (count 0)", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          texture: { index: 0, uv: { x: 0, y: 0, width: 0.5, height: 0.5 } },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.index 0 is not a declared texture/,
    );
  });

  it("(c) rejects a uv field < 0", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: -0.1, y: 0, width: 0.5, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.uv\.x must be a number in 0\.\.1/,
    );
  });

  it("(c) rejects a uv field > 1", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0, y: 0, width: 1.1, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.uv\.width must be a number in 0\.\.1/,
    );
  });

  it("(c) rejects a non-finite uv field", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0, y: Infinity, width: 0.5, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.uv\.y must be a number in 0\.\.1/,
    );
  });

  it("(d) rejects x + width > 1", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0.6, y: 0, width: 0.5, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.uv exceeds atlas bounds/,
    );
  });

  it("(d) rejects y + height > 1", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0, y: 0.6, width: 0.5, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.texture\.uv exceeds atlas bounds/,
    );
  });

  it("accepts a rect that exactly touches the right/bottom edge (x+width===1)", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0.5, y: 0, width: 0.5, height: 1 },
    });
    expect(() => parseIkiModel(input)).not.toThrow();
  });

  it("accepts a rect where float sum 0.1+0.9 is within epsilon of 1", () => {
    const input = modelWithTexture({
      index: 0,
      uv: { x: 0.1, y: 0, width: 0.9, height: 0.5 },
    });
    expect(() => parseIkiModel(input)).not.toThrow();
  });
});

describe("loadIkiModel", () => {
  it("parses a valid JSON string", () => {
    const model = loadIkiModel(JSON.stringify(validModel()));
    expect(model.name).toBe("test");
  });

  it("throws IkiFormatError on malformed JSON", () => {
    expect(() => loadIkiModel("{ not json")).toThrow(IkiFormatError);
    expect(() => loadIkiModel("{ not json")).toThrow(/invalid JSON/);
  });

  it("propagates schema errors from the parsed object", () => {
    expect(() => loadIkiModel('{"version": 1}')).toThrow(
      /canvas must be an object/,
    );
  });
});

// ── Deformer tests ────────────────────────────────────────────────────────────

/** Minimal valid deformer entry. */
function makeDeformer(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { id, pivot: { x: 0, y: 0 }, ...overrides };
}

describe("deformers — happy path", () => {
  it("(a) valid two-level hierarchy parses without error", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("head"),
        makeDeformer("jaw", {
          parent: "head",
          transform: { x: 0, y: -50, rotation: 5 },
          bindings: [
            { parameter: "ParamA", channel: "rotate", from: 0, to: 30 },
          ],
        }),
      ],
      parts: [{ ...validModel().parts[0], deformer: "jaw" }],
    };
    const model = parseIkiModel(input);
    expect(model.deformers).toHaveLength(2);
    expect(model.deformers![1].parent).toBe("head");
    expect(model.parts[0].deformer).toBe("jaw");
  });

  it("(b) root deformer (omitted parent) is valid", () => {
    const input = { ...validModel(), deformers: [makeDeformer("root")] };
    const model = parseIkiModel(input);
    expect(model.deformers![0].parent).toBeUndefined();
  });

  it("back-compat: model with no deformers and no part.deformer still validates", () => {
    const model = parseIkiModel(validModel());
    expect(model.deformers).toBeUndefined();
    expect(model.parts[0].deformer).toBeUndefined();
  });
});

describe("deformers — parent errors", () => {
  it("(b) unknown parent throws", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("child", { parent: "nonexistent" })],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.parent "nonexistent" is not a declared deformer/,
    );
  });

  it("(c) self-parent throws", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("loop", { parent: "loop" })],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.parent "loop" is a self-reference/,
    );
  });

  it("(d) cycle throws", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("a", { parent: "b" }),
        makeDeformer("b", { parent: "a" }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/deformers contain a cycle/);
  });
});

describe("deformers — id collision errors", () => {
  it("(e) duplicate deformer id throws", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("dup"), makeDeformer("dup")],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[1\]\.id "dup" collides with a previous deformer id/,
    );
  });

  it("(f) deformer id colliding with a part id throws", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("part1")],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.id "part1" collides with parts\[0\]\.id/,
    );
  });
});

describe("deformers — cross-reference errors", () => {
  it("(g) dangling part.deformer throws", () => {
    const input = {
      ...validModel(),
      parts: [{ ...validModel().parts[0], deformer: "ghost" }],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.deformer "ghost" is not a declared deformer/,
    );
  });

  it("(h) deformer binding referencing unknown parameter throws", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("d0", {
          bindings: [
            { parameter: "NoSuchParam", channel: "rotate", from: 0, to: 1 },
          ],
        }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /"NoSuchParam" is not a declared parameter/,
    );
  });
});

describe("deformers — opacity rejection", () => {
  it("(i) deformer with transform.opacity throws", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("d0", { transform: { x: 0, y: 0, opacity: 0.5 } }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.transform\.opacity is not supported on a deformer \(matrix-only\)/,
    );
  });

  it("(j) deformer binding with channel 'opacity' throws", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("d0", {
          bindings: [
            { parameter: "ParamA", channel: "opacity", from: 0, to: 1 },
          ],
        }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.bindings\[0\]\.channel "opacity" is not supported on a deformer/,
    );
  });
});

describe("non-finite number rejection", () => {
  it("rejects Infinity in deformer pivot.x", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("d0", { pivot: { x: Infinity, y: 0 } })],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.pivot\.x must be a finite number/,
    );
  });

  it("rejects -Infinity in deformer pivot.y", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("d0", { pivot: { x: 0, y: -Infinity } })],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.pivot\.y must be a finite number/,
    );
  });

  it("rejects Infinity in deformer transform field", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("d0", { transform: { x: Infinity, y: 0 } })],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.transform\.x must be a finite number/,
    );
  });

  it("rejects Infinity in deformer binding from", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("d0", {
          bindings: [
            { parameter: "ParamA", channel: "rotate", from: Infinity, to: 1 },
          ],
        }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.bindings\[0\]\.from must be a finite number/,
    );
  });

  it("rejects Infinity in deformer binding to", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("d0", {
          bindings: [
            { parameter: "ParamA", channel: "rotate", from: 0, to: Infinity },
          ],
        }),
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /deformers\[0\]\.bindings\[0\]\.to must be a finite number/,
    );
  });

  it("rejects Infinity in part transform field", () => {
    const input = validModel();
    input.parts[0].transform = { x: Infinity, y: 0 } as never;
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.transform\.x must be a finite number/,
    );
  });

  it("rejects Infinity in part binding from", () => {
    const input = validModel();
    (input.parts[0].bindings[0] as Record<string, unknown>).from = Infinity;
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.bindings\[0\]\.from must be a finite number/,
    );
  });
});

// ── Mesh + warp tests ─────────────────────────────────────────────────────────

/** A valid 4-vertex (2×2 grid split into 2 triangles) mesh. */
function validMesh() {
  return {
    // 4 vertices => 8 components: bottom-left, bottom-right, top-right, top-left
    vertices: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5],
    uvs: [0, 1, 1, 1, 1, 0, 0, 0],
    indices: [0, 1, 2, 0, 2, 3],
  };
}

/** A model with a part that has a valid mesh and a 2-keyform warp. */
function modelWithMesh() {
  return {
    ...validModel(),
    parts: [
      {
        ...validModel().parts[0],
        mesh: validMesh(),
        warps: [
          {
            parameter: "ParamA",
            keyforms: [
              { value: -1, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
              { value: 1, offsets: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] },
            ],
          },
        ],
      },
    ],
  };
}

describe("mesh + warp", () => {
  it("(a) happy path — part with valid mesh and 2-keyform warp parses and round-trips", () => {
    const model = parseIkiModel(modelWithMesh());
    const part = model.parts[0];
    expect(part.mesh).toBeDefined();
    expect(part.mesh!.vertices).toEqual([
      -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5,
    ]);
    expect(part.mesh!.uvs).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    expect(part.mesh!.indices).toEqual([0, 1, 2, 0, 2, 3]);
    expect(part.warps).toHaveLength(1);
    expect(part.warps![0].parameter).toBe("ParamA");
    expect(part.warps![0].keyforms).toHaveLength(2);
    expect(part.warps![0].keyforms[0].value).toBe(-1);
    expect(part.warps![0].keyforms[1].offsets).toEqual([
      0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8,
    ]);
  });

  it("(b) back-compat — mesh-less part still validates and mesh/warps are undefined", () => {
    const model = parseIkiModel(validModel());
    expect(model.parts[0].mesh).toBeUndefined();
    expect(model.parts[0].warps).toBeUndefined();
  });

  it("(c) uvs length !== vertices length throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), uvs: [0, 1, 1, 1] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /uvs length must equal vertices length/,
    );
  });

  it("(c2) uvs entry outside 0..1 throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), uvs: [0, 1, 1, 1, 1, 0, 0, 1.5] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /uvs\[7\] must be a number in 0\.\.1/,
    );
  });

  it("(d) odd vertices length throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), vertices: [-0.5, -0.5, 0.5, -0.5, 0.5] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /vertices must have an even length \(x,y pairs\)/,
    );
  });

  it("(e) indices length not a positive multiple of 3 throws", () => {
    const notMultiple = {
      ...validModel(),
      parts: [
        { ...validModel().parts[0], mesh: { ...validMesh(), indices: [0, 1] } },
      ],
    };
    expect(() => parseIkiModel(notMultiple)).toThrow(
      /indices length must be a positive multiple of 3/,
    );

    const empty = {
      ...validModel(),
      parts: [
        { ...validModel().parts[0], mesh: { ...validMesh(), indices: [] } },
      ],
    };
    expect(() => parseIkiModel(empty)).toThrow(
      /indices length must be a positive multiple of 3/,
    );
  });

  it("(f) out-of-range index throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), indices: [0, 1, 99] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /indices\[2\] 99 is out of range/,
    );
  });

  it("(f2) vertexCount > 65536 throws exceeds the 65536-vertex limit", () => {
    const bigVertexCount = 65537;
    const vertices = Array.from({ length: bigVertexCount * 2 }, (_, i) =>
      i % 2 === 0 ? i * 0.000001 : 0,
    );
    const uvs = Array.from({ length: bigVertexCount * 2 }, () => 0);
    const indices = [0, 1, 2];
    const input = {
      ...validModel(),
      parts: [{ ...validModel().parts[0], mesh: { vertices, uvs, indices } }],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /vertices exceeds the 65536-vertex limit/,
    );
  });

  it("(g) keyform offsets length !== vertices length throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: 0, offsets: [0, 0] }, // wrong length (should be 8)
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /offsets length must equal mesh vertices length/,
    );
  });

  it("(h) empty keyforms array throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [{ parameter: "ParamA", keyforms: [] }],
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /keyforms must be a non-empty array/,
    );
  });

  it("(i) descending/equal keyform value throws sorted ascending", () => {
    const descending = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: 1, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
                { value: 0, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(descending)).toThrow(
      /keyforms must be sorted ascending by value/,
    );

    const equal = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: 0, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
                { value: 0, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(equal)).toThrow(
      /keyforms must be sorted ascending by value/,
    );
  });

  it("(j) warps without mesh throws requires a mesh", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          warps: [
            {
              parameter: "ParamA",
              keyforms: [{ value: 0, offsets: [] }],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/warps requires a mesh/);
  });

  it("(k) warp.parameter not declared throws is not a declared parameter", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "NoSuchParam",
              keyforms: [{ value: 0, offsets: [0, 0, 0, 0, 0, 0, 0, 0] }],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /"NoSuchParam" is not a declared parameter/,
    );
  });

  it("(l) non-finite number in vertices throws finite-number message", () => {
    const badVertices = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: {
            ...validMesh(),
            vertices: [-0.5, -0.5, 0.5, NaN, 0.5, 0.5, -0.5, 0.5],
          },
        },
      ],
    };
    expect(() => parseIkiModel(badVertices)).toThrow(/must be a finite number/);

    const badUvs = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), uvs: [0, 1, 1, Infinity, 1, 0, 0, 0] },
        },
      ],
    };
    expect(() => parseIkiModel(badUvs)).toThrow(/must be a finite number/);

    const badOffsets = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [{ value: 0, offsets: [0, 0, 0, NaN, 0, 0, 0, 0] }],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(badOffsets)).toThrow(/must be a finite number/);
  });

  it("(f3) non-integer (float) index is rejected", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: { ...validMesh(), indices: [0, 1.5, 2] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/is out of range/);
  });

  it("(warps-non-array) warps that is not an array throws", () => {
    const input = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: 42,
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/warps must be an array/);
  });

  it("(m) keyform value outside parameter range throws outside parameter range", () => {
    // ParamA is declared min:-1, max:1. A keyform value of 100 is out of range.
    const outOfRange = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
                {
                  value: 100,
                  offsets: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(outOfRange)).toThrow(
      /outside parameter .* range/,
    );
  });

  it("(m2) keyform values within parameter range still pass validation", () => {
    const inRange = {
      ...validModel(),
      parts: [
        {
          ...validModel().parts[0],
          mesh: validMesh(),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
                { value: 1, offsets: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8] },
              ],
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(inRange)).not.toThrow();
  });
});

// ── Warp deformer tests ────────────────────────────────────────────────────────

/**
 * Builds a minimal valid warp deformer. cols=2, rows=1 → 3*2=6 points.
 * Grid: row 0 (top, y=10): x=-10,-0,10; row 1 (bottom, y=-10): x=-10,0,10.
 * Points flat: [-10,10, 0,10, 10,10, -10,-10, 0,-10, 10,-10]
 */
function makeWarpDeformer(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const pts = [-10, 10, 0, 10, 10, 10, -10, -10, 0, -10, 10, -10];
  return {
    kind: "warp",
    id,
    grid: { cols: 2, rows: 1, points: pts },
    ...overrides,
  };
}

/** A valid 3-vertex mesh for warp-child tests. */
function warpChildMesh() {
  return {
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  };
}

/** A model with a single warp deformer and a mesh part referencing it. */
function modelWithWarpDeformer() {
  return {
    ...validModel(),
    deformers: [makeWarpDeformer("faceWarp")],
    parts: [
      {
        ...validModel().parts[0],
        deformer: "faceWarp",
        mesh: warpChildMesh(),
      },
    ],
  };
}

describe("warp deformers — happy path", () => {
  it("(a) valid warp deformer with a mesh child parses and returns correct structure", () => {
    const model = parseIkiModel(modelWithWarpDeformer());
    expect(model.deformers).toHaveLength(1);
    const wd = model.deformers![0];
    expect(wd.kind).toBe("warp");
    expect(wd.id).toBe("faceWarp");
    if (wd.kind === "warp") {
      expect(wd.grid.cols).toBe(2);
      expect(wd.grid.rows).toBe(1);
      expect(wd.grid.points).toHaveLength(12);
    }
    expect(model.parts[0].mesh).toBeDefined();
    expect(model.parts[0].deformer).toBe("faceWarp");
  });

  it("(b) warp deformer with optional warps array parses", () => {
    const input = {
      ...modelWithWarpDeformer(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: Array(12).fill(0) },
                { value: 1, offsets: Array(12).fill(0.5) },
              ],
            },
          ],
        },
      ],
    };
    const model = parseIkiModel(input);
    const wd = model.deformers![0];
    if (wd.kind === "warp") {
      expect(wd.warps).toHaveLength(1);
      expect(wd.warps![0].parameter).toBe("ParamA");
      expect(wd.warps![0].keyforms).toHaveLength(2);
    }
  });

  it("(c) omitted kind parses as matrix (back-compat)", () => {
    const input = {
      ...validModel(),
      deformers: [makeDeformer("head")],
    };
    const model = parseIkiModel(input);
    expect(model.deformers).toHaveLength(1);
    // kind is undefined for matrix deformers (omitted)
    expect(model.deformers![0].kind).toBeUndefined();
  });

  it("(d) matrix deformer parented to matrix parses (existing hierarchy)", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("root"),
        makeDeformer("child", { parent: "root" }),
      ],
    };
    const model = parseIkiModel(input);
    expect(model.deformers).toHaveLength(2);
    expect(model.deformers![1].parent).toBe("root");
  });

  it("(e) warp deformer parented to a matrix deformer is valid", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("headDeformer"),
        makeWarpDeformer("faceWarp", { parent: "headDeformer" }),
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    const model = parseIkiModel(input);
    expect(model.deformers![1].parent).toBe("headDeformer");
  });

  it("(f) a deformer listed before its parent parses: array order is free", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("jaw", { parent: "faceWarp" }),
        makeWarpDeformer("faceWarp", { parent: "headDeformer" }),
        makeDeformer("headDeformer"),
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    const model = parseIkiModel(input);
    expect(model.deformers!.map((d) => d.id)).toEqual([
      "jaw",
      "faceWarp",
      "headDeformer",
    ]);
  });
});

describe("warp deformers — kind dispatch errors", () => {
  it("(a) unknown kind throws /is not a known deformer kind/", () => {
    const input = {
      ...validModel(),
      deformers: [{ kind: "bend", id: "d0", pivot: { x: 0, y: 0 } }],
    };
    expect(() => parseIkiModel(input)).toThrow(/is not a known deformer kind/);
  });

  it("(b) explicit kind:'matrix' is treated as matrix deformer", () => {
    const input = {
      ...validModel(),
      deformers: [{ kind: "matrix", id: "d0", pivot: { x: 0, y: 0 } }],
    };
    const model = parseIkiModel(input);
    expect(model.deformers![0].kind).toBe(undefined); // parseDeformer doesn't write kind back
    // Actually the type is IkiMatrixDeformer with kind?:"matrix" but parseDeformer
    // returns {id, parent, pivot, transform, bindings} without explicitly setting kind.
    // The important thing is it didn't throw.
    expect(model.deformers![0].id).toBe("d0");
  });
});

describe("warp deformers — grid validation errors", () => {
  it("(a) grid.points length mismatch throws /grid\\.points length .* must equal/", () => {
    const input = {
      ...modelWithWarpDeformer(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: 2, points: [0, 0, 1, 0, 2, 0] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /grid\.points length .* must equal/,
    );
  });

  it("(b) cols not a positive integer throws /must be a positive integer/", () => {
    const input = {
      ...modelWithWarpDeformer(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 0, rows: 1, points: [] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/must be a positive integer/);
  });

  it("(b2) rows not a positive integer throws /must be a positive integer/", () => {
    const input = {
      ...modelWithWarpDeformer(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: -1, points: [] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/must be a positive integer/);
  });

  it("(b3) cols as float throws /must be a positive integer/", () => {
    const input = {
      ...modelWithWarpDeformer(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 1.5, rows: 1, points: [] },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/must be a positive integer/);
  });

  it("(c) irregular grid — point nudged off its row/col throws /must be a regular axis-aligned grid/", () => {
    // 2x1 grid but nudge point [1] off its row-0 y slightly
    const pts = [-10, 10, 0, 9, 10, 10, -10, -10, 0, -10, 10, -10];
    const input = {
      ...validModel(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: 1, points: pts },
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /must be a regular axis-aligned grid/,
    );
  });

  it("(d) reversed x (column 0 rightmost) throws /must be a regular axis-aligned grid/", () => {
    // x DECREASES by column: col0=10, col1=0, col2=-10
    const pts = [10, 10, 0, 10, -10, 10, 10, -10, 0, -10, -10, -10];
    const input = {
      ...validModel(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: 1, points: pts },
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /must be a regular axis-aligned grid/,
    );
  });

  it("(e) reversed y (row 0 at bottom, y increasing by row) throws /must be a regular axis-aligned grid/", () => {
    // y INCREASES by row: row0=-10 (bottom), row1=10 (top)
    const pts = [-10, -10, 0, -10, 10, -10, -10, 10, 0, 10, 10, 10];
    const input = {
      ...validModel(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: 1, points: pts },
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /must be a regular axis-aligned grid/,
    );
  });

  it("(f) zero-width column (duplicate x) throws /must be a regular axis-aligned grid/", () => {
    // col0 and col1 have same x=0 → no strictly increasing
    const pts = [0, 10, 0, 10, 10, 10, 0, -10, 0, -10, 10, -10];
    const input = {
      ...validModel(),
      deformers: [
        {
          kind: "warp",
          id: "faceWarp",
          grid: { cols: 2, rows: 1, points: pts },
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /must be a regular axis-aligned grid/,
    );
  });
});

describe("warp deformers — grid warp keyform errors", () => {
  function modelWithWarpAndKeyform(keyformOverride: Record<string, unknown>) {
    return {
      ...validModel(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [keyformOverride],
            },
          ],
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
  }

  it("(a) grid keyform offsets length mismatch throws /offsets length must equal grid\\.points length/", () => {
    const input = modelWithWarpAndKeyform({ value: 0, offsets: [0, 0] }); // grid has 12 components
    expect(() => parseIkiModel(input)).toThrow(
      /offsets length must equal grid\.points length/,
    );
  });

  it("(b) grid keyform value outside parameter range throws /outside parameter .* range/", () => {
    // ParamA is min:-1, max:1; value of 5 is out of range
    const input = modelWithWarpAndKeyform({
      value: 5,
      offsets: Array(12).fill(0),
    });
    expect(() => parseIkiModel(input)).toThrow(/outside parameter .* range/);
  });

  it("(c) grid keyform values not ascending throws /keyforms must be sorted ascending/", () => {
    const input = {
      ...validModel(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: 1, offsets: Array(12).fill(0) },
                { value: -1, offsets: Array(12).fill(0) },
              ],
            },
          ],
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /keyforms must be sorted ascending/,
    );
  });

  it("(d) several grid warps on distinct parameters parse, in input order", () => {
    const warpOn = (parameter: string) => ({
      parameter,
      keyforms: [{ value: 0, offsets: Array(12).fill(0) }],
    });
    const base = validModel();
    const input = {
      ...base,
      parameters: [
        ...base.parameters,
        { id: "ParamB", name: "B", min: -1, max: 1, default: 0 },
      ],
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [warpOn("ParamA"), warpOn("ParamB")],
        },
      ],
      parts: [
        {
          ...base.parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    const model = parseIkiModel(input);
    const wd = model.deformers![0];
    if (wd.kind !== "warp") throw new Error("expected a warp deformer");
    expect(wd.warps).toHaveLength(2);
    expect(wd.warps?.map((w) => w.parameter)).toEqual(["ParamA", "ParamB"]);
  });

  it("(e) two grid warps on the same parameter throw", () => {
    const oneWarp = {
      parameter: "ParamA",
      keyforms: [{ value: 0, offsets: Array(12).fill(0) }],
    };
    const input = {
      ...validModel(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [oneWarp, oneWarp],
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /warps\[1\]\.parameter "ParamA" is already driven by warps\[0\]/,
    );
  });

  it("(f) two grid warps plus warp2d still throw the XOR error", () => {
    const warpOn = (parameter: string) => ({
      parameter,
      keyforms: [{ value: 0, offsets: Array(12).fill(0) }],
    });
    const input = {
      ...modelWith2DWarp(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [warpOn("ParamX"), warpOn("ParamY")],
          warp2d: {
            parameter: "ParamX",
            parameterY: "ParamY",
            valuesX: [-1, 1],
            valuesY: [-1, 1],
            keyforms2d: [
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
            ],
          },
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /declares only one of warps \(1D\) or warp2d \(2D\)/,
    );
  });
});

describe("warp deformers — mesh-required cross-check", () => {
  it("(a) warp-deformer child without mesh throws /is a warp deformer and requires .*\\.mesh/", () => {
    const input = {
      ...validModel(),
      deformers: [makeWarpDeformer("faceWarp")],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          // no mesh!
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /is a warp deformer and requires .*\.mesh/,
    );
  });

  it("(b) warp-deformer child with mesh does not throw", () => {
    expect(() => parseIkiModel(modelWithWarpDeformer())).not.toThrow();
  });
});

describe("warp deformers — kind-aware parent restrictions", () => {
  it("(a) warp deformer parented to a warp deformer throws /must be a matrix deformer/", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeWarpDeformer("warp1"),
        makeWarpDeformer("warp2", { parent: "warp1" }),
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "warp2",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/must be a matrix deformer/);
  });

  /** faceWarp (rest grid x -10..10, y -10..10) with a matrix child "jaw". */
  function modelWithMatrixUnderWarp(pivot: { x: number; y: number }) {
    return {
      ...validModel(),
      deformers: [
        makeWarpDeformer("faceWarp"),
        makeDeformer("jaw", { parent: "faceWarp", pivot }),
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
  }

  it("(b) matrix deformer parented to a warp deformer parses", () => {
    const model = parseIkiModel(modelWithMatrixUnderWarp({ x: 0, y: 0 }));
    expect(model.deformers![1].parent).toBe("faceWarp");
  });

  it("(c) matrix child whose pivot lies outside the warp's rest grid throws", () => {
    expect(() =>
      parseIkiModel(modelWithMatrixUnderWarp({ x: 11, y: 0 })),
    ).toThrow(
      /deformers\[1\]\.pivot \(11, 0\) lies outside its warp parent "faceWarp" rest grid x -10\.\.10, y -10\.\.10/,
    );
  });

  it("(d) matrix child whose pivot sits exactly on a rest-grid corner parses (inclusive bounds)", () => {
    expect(() =>
      parseIkiModel(modelWithMatrixUnderWarp({ x: 10, y: -10 })),
    ).not.toThrow();
  });
});

describe("warp deformers — cycle and dangling parent with warp deformer present", () => {
  it("(a) dangling parent on a warp deformer throws /is not a declared deformer/", () => {
    const input = {
      ...validModel(),
      deformers: [makeWarpDeformer("faceWarp", { parent: "nonexistent" })],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(/is not a declared deformer/);
  });

  it("(b) cycle involving a warp deformer throws /deformers contain a cycle/", () => {
    const input = {
      ...validModel(),
      deformers: [
        makeDeformer("matA", { parent: "faceWarp" }),
        makeWarpDeformer("faceWarp", { parent: "matA" }),
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    // matA -> faceWarp -> matA: each edge is a legal kind pairing, so only the
    // cycle walk can reject it.
    expect(() => parseIkiModel(input)).toThrow(/deformers contain a cycle/);
  });
});

// ── 2D warp deformer tests ─────────────────────────────────────────────────────

/**
 * A model with two declared parameters and a warp deformer that carries a
 * 3×3 warp2d (valuesX: 3 stops, valuesY: 3 stops → 9 keyforms).
 *
 * makeWarpDeformer uses cols:2, rows:1 → (2+1)*(1+1)=6 points → 12 components.
 * Each IkiGrid2DKeyform.offsets must be length 12.
 */
function modelWith2DWarp(warp2dOverride?: Record<string, unknown>) {
  const offsets12 = Array(12).fill(0);
  const defaultWarp2d = {
    parameter: "ParamX",
    parameterY: "ParamY",
    valuesX: [-1, 0, 1],
    valuesY: [-1, 0, 1],
    // 3*3 = 9 keyforms
    keyforms2d: Array(9)
      .fill(null)
      .map(() => ({ offsets: [...offsets12] })),
  };
  return {
    ...validModel(),
    parameters: [
      { id: "ParamA", name: "A", min: -1, max: 1, default: 0 },
      { id: "ParamX", min: -1, max: 1, default: 0 },
      { id: "ParamY", min: -1, max: 1, default: 0 },
    ],
    parts: [
      {
        ...validModel().parts[0],
        bindings: [
          { parameter: "ParamA", channel: "translateX", from: 0, to: 5 },
        ],
        deformer: "faceWarp",
        mesh: warpChildMesh(),
      },
    ],
    deformers: [
      {
        ...makeWarpDeformer("faceWarp"),
        warp2d: warp2dOverride ?? defaultWarp2d,
      },
    ],
  };
}

describe("warp deformers — 2D warp (warp2d) happy path", () => {
  it("(a) 3×3 warp2d round-trips: valuesX, valuesY, keyforms2d are preserved", () => {
    const input = modelWith2DWarp();
    const model = parseIkiModel(structuredClone(input));
    const wd = model.deformers![0];
    expect(wd.kind).toBe("warp");
    if (wd.kind === "warp") {
      expect(wd.warp2d).toBeDefined();
      const w = wd.warp2d!;
      expect(w.parameter).toBe("ParamX");
      expect(w.parameterY).toBe("ParamY");
      expect(w.valuesX).toEqual([-1, 0, 1]);
      expect(w.valuesY).toEqual([-1, 0, 1]);
      expect(w.keyforms2d).toHaveLength(9);
      for (const kf of w.keyforms2d) {
        expect(kf.offsets).toHaveLength(12);
      }
      // row-major order: cell (i=1, j=2) is at index j*valuesX.length + i = 2*3+1 = 7
      expect(w.keyforms2d[7].offsets).toEqual(Array(12).fill(0));
    }
  });

  it("(b) asymmetric 2×3 warp2d (valuesX:2, valuesY:3 → 6 keyforms) parses", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [-1, 0, 1],
      keyforms2d: Array(6)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    const model = parseIkiModel(structuredClone(input));
    const wd = model.deformers![0];
    if (wd.kind === "warp") {
      expect(wd.warp2d!.keyforms2d).toHaveLength(6);
      expect(wd.warp2d!.valuesX).toEqual([-1, 1]);
      expect(wd.warp2d!.valuesY).toEqual([-1, 0, 1]);
    }
  });

  it("(c) 1D back-compat: model with warps (no warp2d) still parses unchanged", () => {
    const input = {
      ...validModel(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [
            {
              parameter: "ParamA",
              keyforms: [
                { value: -1, offsets: Array(12).fill(0) },
                { value: 1, offsets: Array(12).fill(0.5) },
              ],
            },
          ],
        },
      ],
      parts: [
        {
          ...validModel().parts[0],
          deformer: "faceWarp",
          mesh: warpChildMesh(),
        },
      ],
    };
    const model = parseIkiModel(structuredClone(input));
    const wd = model.deformers![0];
    if (wd.kind === "warp") {
      expect(wd.warps).toHaveLength(1);
      expect(wd.warps![0].parameter).toBe("ParamA");
      expect(wd.warp2d).toBeUndefined();
    }
  });
});

describe("warp deformers — 2D warp (warp2d) error paths", () => {
  it("(a) both non-empty warps and warp2d present throws XOR error", () => {
    const validWarp2d = {
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [-1, 1],
      keyforms2d: [
        { offsets: Array(12).fill(0) },
        { offsets: Array(12).fill(0) },
        { offsets: Array(12).fill(0) },
        { offsets: Array(12).fill(0) },
      ],
    };
    const input = {
      ...modelWith2DWarp(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [{ parameter: "ParamA", keyforms: [] }], // non-empty — must trigger XOR
          warp2d: validWarp2d,
        },
      ],
    };
    expect(() => parseIkiModel(input)).toThrow(
      /declares only one of warps \(1D\) or warp2d \(2D\), not both/,
    );
  });

  it("(a2) empty warps array with warp2d does NOT throw — empty warps is treated as absent", () => {
    const input = {
      ...modelWith2DWarp(),
      deformers: [
        {
          ...makeWarpDeformer("faceWarp"),
          warps: [], // inert empty array — must NOT trigger XOR error
          warp2d: {
            parameter: "ParamX",
            parameterY: "ParamY",
            valuesX: [-1, 1],
            valuesY: [-1, 1],
            keyforms2d: [
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
              { offsets: Array(12).fill(0) },
            ],
          },
        },
      ],
    };
    const model = parseIkiModel(input);
    const wd = model.deformers!.find((d) => d.id === "faceWarp") as {
      warp2d?: unknown;
      warps?: unknown[];
    };
    expect(wd.warp2d).toBeDefined();
    // empty warps is normalized to absent so the output satisfies the XOR contract
    expect(wd.warps).toBeUndefined();
  });

  it("(b) keyforms2d.length !== valuesX.length * valuesY.length throws with actual + expected", () => {
    const offsets12 = Array(12).fill(0);
    // valuesX:3, valuesY:3 → expect 9; supply 4
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 0, 1],
      valuesY: [-1, 0, 1],
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /keyforms2d length 4 must equal valuesX\.length \* valuesY\.length = 9/,
    );
  });

  it("(c) offset length mismatch in keyforms2d throws /offsets length must equal grid\.points length/", () => {
    // grid has 12 components; supply 6 in a keyform
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [-1, 1],
      keyforms2d: [
        { offsets: Array(12).fill(0) },
        { offsets: Array(12).fill(0) },
        { offsets: Array(12).fill(0) },
        { offsets: Array(6).fill(0) }, // wrong length at index 3
      ],
    });
    expect(() => parseIkiModel(input)).toThrow(
      /keyforms2d\[3\]\.offsets length must equal grid\.points length/,
    );
  });

  it("(d) valuesX with only one entry throws axis length error", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [0],
      valuesY: [-1, 1],
      keyforms2d: [{ offsets: [...offsets12] }, { offsets: [...offsets12] }],
    });
    expect(() => parseIkiModel(input)).toThrow(
      /valuesX must have at least 2 entries/,
    );
  });

  it("(e) valuesY with only one entry throws axis length error", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [0],
      keyforms2d: [{ offsets: [...offsets12] }, { offsets: [...offsets12] }],
    });
    expect(() => parseIkiModel(input)).toThrow(
      /valuesY must have at least 2 entries/,
    );
  });

  it("(f) non-ascending valuesX throws /valuesX must be strictly ascending/", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [1, -1], // descending
      valuesY: [-1, 1],
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /valuesX must be strictly ascending/,
    );
  });

  it("(g) non-ascending valuesY throws /valuesY must be strictly ascending/", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [0, 0], // equal (not strictly ascending)
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /valuesY must be strictly ascending/,
    );
  });

  it("(h) valuesY entry outside parameterY range throws out-of-range message", () => {
    // ParamY has min:-1, max:1; supply a valuesY entry of 2.0
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [-1, 2.0], // 2.0 out of range
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /valuesY\[1\] 2 is outside parameter "ParamY" range/,
    );
  });

  it("(i) undeclared parameterY throws /is not a declared parameter/", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "NoSuchParam",
      valuesX: [-1, 1],
      valuesY: [-1, 1],
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /"NoSuchParam" is not a declared parameter/,
    );
  });

  it("(j) parameter === parameterY throws same-axis error", () => {
    const offsets12 = Array(12).fill(0);
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamX", // same!
      valuesX: [-1, 1],
      valuesY: [-1, 1],
      keyforms2d: Array(4)
        .fill(null)
        .map(() => ({ offsets: [...offsets12] })),
    });
    expect(() => parseIkiModel(input)).toThrow(
      /parameter and .*parameterY must be different/,
    );
  });

  it("(k) missing any required field (e.g. no keyforms2d) throws incomplete shape error", () => {
    const input = modelWith2DWarp({
      parameter: "ParamX",
      parameterY: "ParamY",
      valuesX: [-1, 1],
      valuesY: [-1, 1],
      // keyforms2d intentionally omitted
    });
    expect(() => parseIkiModel(input)).toThrow(
      /must declare parameter, parameterY, valuesX, valuesY, and keyforms2d/,
    );
  });
});

describe("parseIkiModel — clip masks", () => {
  const tri = () => ({
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  });
  const meshPart = (id: string, order: number, extra: object = {}) => ({
    id,
    color: [1, 1, 1, 1],
    width: 1,
    height: 1,
    order,
    transform: { x: 0, y: 0 },
    mesh: tri(),
    ...extra,
  });

  /** A mask part `eyeWhite` (mesh) and a consumer `iris` carrying `clip`. */
  function clipModel(clip: unknown, maskExtra: object = {}) {
    return {
      version: IKI_FORMAT_VERSION,
      name: "clip",
      canvas: { width: 100, height: 100 },
      parameters: [],
      parts: [
        meshPart("eyeWhite", 0, maskExtra),
        meshPart("iris", 1, { clip }),
      ],
    };
  }

  it("accepts a consumer clipped by a mesh mask", () => {
    const model = parseIkiModel(clipModel({ masks: ["eyeWhite"] }));
    expect(model.parts[1].clip).toEqual({ masks: ["eyeWhite"] });
  });

  it("rejects an unknown mask reference", () => {
    expect(() => parseIkiModel(clipModel({ masks: ["nope"] }))).toThrow(
      /parts\[1\]\.clip\.masks\[0\] "nope" is not a declared part/,
    );
  });

  it("rejects self-clip", () => {
    expect(() => parseIkiModel(clipModel({ masks: ["iris"] }))).toThrow(
      /cannot clip itself/,
    );
  });

  it("rejects a duplicate mask reference", () => {
    expect(() =>
      parseIkiModel(clipModel({ masks: ["eyeWhite", "eyeWhite"] })),
    ).toThrow(/duplicate mask reference/);
  });

  it("rejects a non-mesh mask", () => {
    const m = clipModel({ masks: ["eyeWhite"] });
    delete (m.parts[0] as Record<string, unknown>).mesh;
    expect(() => parseIkiModel(m)).toThrow(/must reference a part with a mesh/);
  });

  it("rejects a consumer clipped by a mask that is itself clipped (flat only)", () => {
    const m = {
      version: IKI_FORMAT_VERSION,
      name: "nested",
      canvas: { width: 100, height: 100 },
      parameters: [],
      parts: [
        meshPart("base", 0),
        meshPart("eyeWhite", 1, { clip: { masks: ["base"] } }),
        meshPart("iris", 2, { clip: { masks: ["eyeWhite"] } }),
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[2\]\.clip\.masks\[0\] "eyeWhite" is itself clipped; nested masks are not supported/,
    );
  });

  it("rejects an empty masks array", () => {
    expect(() => parseIkiModel(clipModel({ masks: [] }))).toThrow(
      /clip\.masks must not be empty/,
    );
  });

  it("rejects a non-array masks", () => {
    expect(() => parseIkiModel(clipModel({ masks: "eyeWhite" }))).toThrow(
      /clip\.masks must be an array/,
    );
  });

  it("rejects a non-object clip", () => {
    expect(() => parseIkiModel(clipModel("eyeWhite"))).toThrow(
      /\.clip must be an object/,
    );
  });

  it("rejects duplicate part ids (clip refs must resolve unambiguously)", () => {
    const m = clipModel({ masks: ["eyeWhite"] });
    (m.parts[1] as Record<string, unknown>).id = "eyeWhite";
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.id "eyeWhite" collides with parts\[0\]\.id/,
    );
  });
});

describe("parseIkiModel — occlusion", () => {
  const tri = () => ({
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  });
  const meshPart = (id: string, order: number, extra: object = {}) => ({
    id,
    color: [1, 1, 1, 1],
    width: 1,
    height: 1,
    order,
    transform: { x: 0, y: 0 },
    mesh: tri(),
    ...extra,
  });
  const goodOcclusion = () => ({
    by: ["head"],
    parameter: "ParamA",
    stops: [
      { value: 0, amount: 0 },
      { value: 1, amount: 1 },
    ],
  });

  /** An occluder `head` (order 0) and a part `tail` (order 1) carrying `occlusion`. */
  function occModel(occlusion: unknown, tailExtra: object = {}) {
    return {
      version: IKI_FORMAT_VERSION,
      name: "occ",
      canvas: { width: 100, height: 100 },
      parameters: [{ id: "ParamA", min: -1, max: 1, default: 0 }],
      parts: [
        meshPart("head", 0),
        meshPart("tail", 1, { occlusion, ...tailExtra }),
      ],
    };
  }

  it("accepts an occluder drawn before the part", () => {
    const model = parseIkiModel(occModel(goodOcclusion()));
    expect(model.parts[1].occlusion).toEqual(goodOcclusion());
  });

  it("accepts an occluder drawn after the part", () => {
    const m = occModel(goodOcclusion());
    (m.parts[0] as Record<string, unknown>).order = 2;
    expect(parseIkiModel(m).parts[1].occlusion).toEqual(goodOcclusion());
  });

  it("accepts one stop alone", () => {
    const one = { ...goodOcclusion(), stops: [{ value: 0.5, amount: 1 }] };
    expect(parseIkiModel(occModel(one)).parts[1].occlusion).toEqual(one);
  });

  it("round-trips through loadIkiModel", () => {
    const model = parseIkiModel(occModel(goodOcclusion()));
    expect(loadIkiModel(JSON.stringify(model))).toEqual(model);
  });

  it("gives a part without the field no occlusion key", () => {
    const model = parseIkiModel(occModel(undefined));
    expect("occlusion" in model.parts[0]).toBe(false);
    expect("occlusion" in model.parts[1]).toBe(false);
  });

  it("rejects a non-object occlusion", () => {
    expect(() => parseIkiModel(occModel("head"))).toThrow(
      /parts\[1\]\.occlusion must be an object/,
    );
  });

  it.each([
    ["missing", undefined],
    ["a string", "head"],
    ["empty", []],
  ])("rejects a `by` that is %s", (_name, by) => {
    expect(() => parseIkiModel(occModel({ ...goodOcclusion(), by }))).toThrow(
      /parts\[1\]\.occlusion\.by must be a non-empty array/,
    );
  });

  it("rejects a `by` entry that is not a string", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), by: ["head", 3] })),
    ).toThrow(/parts\[1\]\.occlusion\.by\[1\] must be a non-empty string/);
  });

  it("rejects an undeclared parameter", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), parameter: "Nope" })),
    ).toThrow(
      /parts\[1\]\.occlusion\.parameter "Nope" is not a declared parameter/,
    );
  });

  it.each([
    ["missing", undefined],
    ["a string", "0"],
    ["empty", []],
  ])("rejects `stops` that is %s", (_name, stops) => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), stops })),
    ).toThrow(/parts\[1\]\.occlusion\.stops must be a non-empty array/);
  });

  it("rejects a stop that is not an object", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), stops: [0] })),
    ).toThrow(/parts\[1\]\.occlusion\.stops\[0\] must be an object/);
  });

  it("rejects a non-finite stop value", () => {
    expect(() =>
      parseIkiModel(
        occModel({
          ...goodOcclusion(),
          stops: [
            { value: 0, amount: 0 },
            { value: "1", amount: 1 },
          ],
        }),
      ),
    ).toThrow(/parts\[1\]\.occlusion\.stops\[1\]\.value must be a finite/);
  });

  it("rejects a stop value outside the parameter's range", () => {
    expect(() =>
      parseIkiModel(
        occModel({
          ...goodOcclusion(),
          stops: [
            { value: 0, amount: 0 },
            { value: 2, amount: 1 },
          ],
        }),
      ),
    ).toThrow(
      /parts\[1\]\.occlusion\.stops\[1\]\.value 2 is outside parameter "ParamA" range \[-1,1\]/,
    );
  });

  it.each([
    ["equal", 0],
    ["descending", -0.5],
  ])("rejects stop values that are %s", (_name, second) => {
    expect(() =>
      parseIkiModel(
        occModel({
          ...goodOcclusion(),
          stops: [
            { value: 0, amount: 0 },
            { value: second, amount: 1 },
          ],
        }),
      ),
    ).toThrow(
      /parts\[1\]\.occlusion\.stops\[1\]\.value must be strictly ascending/,
    );
  });

  it("rejects a non-finite stop amount", () => {
    expect(() =>
      parseIkiModel(
        occModel({ ...goodOcclusion(), stops: [{ value: 0, amount: null }] }),
      ),
    ).toThrow(/parts\[1\]\.occlusion\.stops\[0\]\.amount must be a finite/);
  });

  it.each([-0.1, 1.5])("rejects a stop amount of %s", (amount) => {
    expect(() =>
      parseIkiModel(
        occModel({ ...goodOcclusion(), stops: [{ value: 0, amount }] }),
      ),
    ).toThrow(
      /parts\[1\]\.occlusion\.stops\[0\]\.amount must be a number in 0\.\.1/,
    );
  });

  it("rejects an occluder that is the part itself", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), by: ["tail"] })),
    ).toThrow(/parts\[1\]\.occlusion\.by\[0\] "tail" cannot occlude itself/);
  });

  it("rejects a repeated occluder", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), by: ["head", "head"] })),
    ).toThrow(/parts\[1\]\.occlusion\.by\[1\] "head" is a duplicate/);
  });

  it("rejects an occluder that is not a declared part", () => {
    expect(() =>
      parseIkiModel(occModel({ ...goodOcclusion(), by: ["nope"] })),
    ).toThrow(/parts\[1\]\.occlusion\.by\[0\] "nope" is not a declared part/);
  });

  it("rejects an occluder without a mesh", () => {
    const m = occModel(goodOcclusion());
    delete (m.parts[0] as Record<string, unknown>).mesh;
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.occlusion\.by\[0\] "head" must reference a part with a mesh/,
    );
  });

  it("rejects a clipped occluder", () => {
    const m = {
      ...occModel(goodOcclusion()),
      parts: [
        meshPart("base", 0),
        meshPart("head", 1, { clip: { masks: ["base"] } }),
        meshPart("tail", 2, { occlusion: goodOcclusion() }),
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[2\]\.occlusion\.by\[0\] "head" is clipped/,
    );
  });

  it("rejects an occluder that is itself occluded", () => {
    const m = {
      ...occModel(goodOcclusion()),
      parts: [
        meshPart("base", 0),
        meshPart("head", 1, {
          occlusion: { ...goodOcclusion(), by: ["base"] },
        }),
        meshPart("tail", 2, { occlusion: goodOcclusion() }),
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[2\]\.occlusion\.by\[0\] "head" is itself occluded/,
    );
  });

  it("rejects a part that is both clipped and occluded", () => {
    const m = occModel(goodOcclusion(), { clip: { masks: ["head"] } });
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.occlusion cannot be combined with parts\[1\]\.clip/,
    );
  });

  it("rejects an occlusion on a part that is a clip mask", () => {
    const m = {
      ...occModel(goodOcclusion()),
      parts: [
        meshPart("head", 0),
        meshPart("tail", 1, { occlusion: goodOcclusion() }),
        meshPart("iris", 2, { clip: { masks: ["tail"] } }),
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.occlusion cannot be declared on a clip mask \(parts\[2\]\.clip uses it\)/,
    );
  });

  it("rejects a parameter that is a physics rig's output", () => {
    const m = {
      ...occModel(goodOcclusion()),
      parameters: [
        { id: "ParamA", min: -1, max: 1, default: 0 },
        { id: "ParamIn", min: -1, max: 1, default: 0 },
      ],
      physics: [
        {
          id: "rig",
          input: { parameter: "ParamIn", weight: 1 },
          output: { parameter: "ParamA", scale: 1 },
          stiffness: 20,
          damping: 4,
          mass: 1,
        },
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.occlusion\.parameter "ParamA" is a physics output/,
    );
  });

  it("rejects a parameter that is a chain segment's output", () => {
    const m = {
      ...occModel(goodOcclusion()),
      parameters: [
        { id: "ParamA", min: -1, max: 1, default: 0 },
        { id: "ParamIn", min: -1, max: 1, default: 0 },
      ],
      deformers: [{ id: "root", pivot: { x: 0, y: 0 }, bindings: [] }],
      physicsChains: [
        {
          id: "chain",
          anchorDeformer: "root",
          gravity: { angle: -90, strength: 35 },
          segments: [
            {
              output: { parameter: "ParamA", scale: 1 },
              mass: 1,
              stiffness: 10,
              damping: 4,
            },
          ],
        },
      ],
    };
    expect(() => parseIkiModel(m)).toThrow(
      /parts\[1\]\.occlusion\.parameter "ParamA" is a physics output/,
    );
  });
});

describe("physics rigs", () => {
  /** A valid model declaring the two params physics rigs reference. */
  function physicsModel(physics: unknown) {
    const m = validModel() as Record<string, unknown>;
    m.parameters = [
      { id: "ParamAngleX", name: "Angle X", min: -30, max: 30, default: 0 },
      {
        id: "ParamHairSwayX",
        name: "Hair Sway",
        min: -20,
        max: 20,
        default: 0,
      },
      {
        id: "ParamAmbientSway",
        name: "Ambient Sway",
        min: -1,
        max: 1,
        default: 0,
      },
      {
        id: "ParamHairSwayZ",
        name: "Hair Sway Z",
        min: -20,
        max: 20,
        default: 0,
      },
    ];
    // validModel()'s part binds "ParamA", which physicsModel no longer declares;
    // repoint it to a declared param so the part itself stays valid.
    (
      m.parts as { bindings: { parameter: string }[] }[]
    )[0].bindings[0].parameter = "ParamAngleX";
    m.physics = physics;
    return m;
  }

  const validRig = {
    id: "hairSway",
    input: { parameter: "ParamAngleX", weight: 1 },
    output: { parameter: "ParamHairSwayX", scale: -10 },
    mass: 1,
    stiffness: 80,
    damping: 10,
  };

  it("parses a valid single rig and round-trips onto model.physics", () => {
    const model = parseIkiModel(physicsModel([validRig]));
    expect(model.physics).toHaveLength(1);
    expect(model.physics?.[0]).toStrictEqual(validRig);
  });

  it("rejects an unknown input.parameter", () => {
    const rig = { ...validRig, input: { parameter: "Nope", weight: 1 } };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.input\.parameter "Nope" is not a declared parameter/,
    );
  });

  it("rejects an unknown output.parameter", () => {
    const rig = { ...validRig, output: { parameter: "Nope", scale: -10 } };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.output\.parameter "Nope" is not a declared parameter/,
    );
  });

  it("rejects input.parameter === output.parameter (anti-feedback)", () => {
    const rig = {
      ...validRig,
      input: { parameter: "ParamAngleX", weight: 1 },
      output: { parameter: "ParamAngleX", scale: -10 },
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]: input\.parameter and output\.parameter must differ \(anti-feedback\)/,
    );
  });

  it("rejects two rigs sharing the same output.parameter", () => {
    const a = { ...validRig, id: "a" };
    const b = { ...validRig, id: "b" };
    expect(() => parseIkiModel(physicsModel([a, b]))).toThrow(
      /physics\[1\]\.output\.parameter "ParamHairSwayX" is already an output of another physics rig/,
    );
  });

  it("rejects two rigs sharing the same id", () => {
    // Same id is caught before the dup-output check in the same loop pass;
    // rig ids must be unique because editor commands key on them.
    const a = { ...validRig, id: "dup" };
    const b = { ...validRig, id: "dup" };
    expect(() => parseIkiModel(physicsModel([a, b]))).toThrow(
      /physics\[1\]\.id "dup" duplicates an earlier physics rig id/,
    );
  });

  it("rejects a rig whose output is another rig's input (feedback loop)", () => {
    // rig 0 outputs ParamHairSwayX; rig 1 reads ParamHairSwayX as input.
    const rig0 = { ...validRig, id: "a" };
    const rig1 = {
      id: "b",
      input: { parameter: "ParamHairSwayX", weight: 1 },
      output: { parameter: "ParamAngleX", scale: -10 },
      mass: 1,
      stiffness: 80,
      damping: 10,
    };
    expect(() => parseIkiModel(physicsModel([rig0, rig1]))).toThrow(
      /physics\[0\]\.output\.parameter "ParamHairSwayX" is used as a physics input \(feedback loops are not supported\)/,
    );
  });

  it("rejects mass <= 0", () => {
    expect(() =>
      parseIkiModel(physicsModel([{ ...validRig, mass: 0 }])),
    ).toThrow(/physics\[0\]\.mass must be > 0/);
  });

  it("rejects stiffness <= 0", () => {
    expect(() =>
      parseIkiModel(physicsModel([{ ...validRig, stiffness: 0 }])),
    ).toThrow(/physics\[0\]\.stiffness must be > 0/);
  });

  it("rejects damping < 0", () => {
    expect(() =>
      parseIkiModel(physicsModel([{ ...validRig, damping: -1 }])),
    ).toThrow(/physics\[0\]\.damping must be >= 0/);
  });

  it("treats physics as optional (omitted => model.physics is undefined)", () => {
    const model = parseIkiModel(validModel());
    expect(model.physics).toBeUndefined();
  });

  /** A rig on two inputs: AngleX lags, the ambient follows (no mode = follow). */
  const multiRig = {
    id: "hairSway",
    inputs: [
      { parameter: "ParamAngleX", weight: 1, mode: "lag" },
      { parameter: "ParamAmbientSway", weight: 0.25 },
    ],
    output: { parameter: "ParamHairSwayX", scale: 14 },
    mass: 1,
    stiffness: 77,
    damping: 4.4,
  };

  it("round-trips mode: lag on input", () => {
    const rig = {
      ...validRig,
      input: { parameter: "ParamAngleX", weight: 1, mode: "lag" },
    };
    const model = parseIkiModel(physicsModel([rig]));
    expect(model.physics?.[0]).toStrictEqual(rig);
  });

  it("round-trips inputs of two entries, keeping a mode and leaving an absent one absent", () => {
    const model = parseIkiModel(physicsModel([multiRig]));
    expect(model.physics?.[0]).toStrictEqual(multiRig);
    expect(model.physics?.[0].inputs?.[1]).not.toHaveProperty("mode");
  });

  it("rejects a rig declaring both input and inputs", () => {
    const rig = { ...multiRig, input: validRig.input };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]: a physics rig declares only one of input or inputs, not both/,
    );
  });

  it("rejects a rig declaring neither input nor inputs", () => {
    const { input: _input, ...rig } = validRig;
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]: a physics rig must declare input or inputs/,
    );
  });

  it("rejects an empty inputs array", () => {
    const rig = { ...multiRig, inputs: [] };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.inputs must be a non-empty array/,
    );
  });

  it("rejects a mode outside follow and lag", () => {
    const rig = {
      ...multiRig,
      inputs: [multiRig.inputs[0], { ...multiRig.inputs[1], mode: "lead" }],
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.inputs\[1\]\.mode must be "follow" or "lag"/,
    );
  });

  it("rejects a mode outside follow and lag on input", () => {
    const rig = {
      ...validRig,
      input: { parameter: "ParamAngleX", weight: 1, mode: "lead" },
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.input\.mode must be "follow" or "lag"/,
    );
  });

  it("rejects a non-numeric weight in inputs", () => {
    const rig = {
      ...multiRig,
      inputs: [
        multiRig.inputs[0],
        { parameter: "ParamAmbientSway", weight: "0.25" },
      ],
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.inputs\[1\]\.weight must be a finite number/,
    );
  });

  it("rejects an undeclared parameter in inputs", () => {
    const rig = {
      ...multiRig,
      inputs: [multiRig.inputs[0], { parameter: "Nope", weight: 1 }],
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.inputs\[1\]\.parameter "Nope" is not a declared parameter/,
    );
  });

  it("rejects a parameter repeated within inputs", () => {
    const rig = {
      ...multiRig,
      inputs: [multiRig.inputs[0], { parameter: "ParamAngleX", weight: 0.5 }],
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]\.inputs\[1\]\.parameter "ParamAngleX" duplicates inputs\[0\]/,
    );
  });

  it("rejects an inputs entry equal to the output (anti-feedback)", () => {
    const rig = {
      ...multiRig,
      inputs: [multiRig.inputs[0], { parameter: "ParamHairSwayX", weight: 1 }],
    };
    expect(() => parseIkiModel(physicsModel([rig]))).toThrow(
      /physics\[0\]: inputs\[1\]\.parameter and output\.parameter must differ \(anti-feedback\)/,
    );
  });

  it("rejects a rig whose output is another rig's second input (feedback loop)", () => {
    // rig 0 reads ParamHairSwayZ as its second input; rig 1 outputs it.
    const rig0 = {
      ...multiRig,
      id: "a",
      inputs: [multiRig.inputs[0], { parameter: "ParamHairSwayZ", weight: 1 }],
    };
    const rig1 = {
      ...validRig,
      id: "b",
      output: { parameter: "ParamHairSwayZ", scale: 9 },
    };
    expect(() => parseIkiModel(physicsModel([rig0, rig1]))).toThrow(
      /physics\[1\]\.output\.parameter "ParamHairSwayZ" is used as a physics input \(feedback loops are not supported\)/,
    );
  });
});

describe("physics chains", () => {
  /** Build a model with a matrix deformer (headDeformer), params for two segment
   *  outputs (SegOut0 / SegOut1), one input param (AngleX), and optionally a warp
   *  deformer (faceWarp). physicsChains is patched in by the callers. */
  function chainModel(
    physicsChains: unknown,
    opts: {
      flatPhysics?: unknown[];
      deformerBindings?: {
        parameter: string;
        channel: string;
        from: number;
        to: number;
      }[];
      extraDeformers?: unknown[];
    } = {},
  ) {
    const deformers: unknown[] = [
      {
        id: "headDeformer",
        pivot: { x: 0, y: 0 },
        bindings: opts.deformerBindings ?? [],
      },
      ...(opts.extraDeformers ?? []),
    ];
    const m: Record<string, unknown> = {
      version: IKI_FORMAT_VERSION,
      name: "chainTest",
      canvas: { width: 100, height: 100 },
      parameters: [
        { id: "AngleX", min: -30, max: 30, default: 0 },
        { id: "SegOut0", min: -60, max: 60, default: 0 },
        { id: "SegOut1", min: -60, max: 60, default: 0 },
      ],
      parts: [
        {
          id: "part1",
          color: [1, 1, 1, 1],
          width: 10,
          height: 10,
          transform: { x: 0, y: 0 },
          order: 0,
        },
      ],
      deformers,
      physicsChains,
    };
    if (opts.flatPhysics !== undefined) {
      m.physics = opts.flatPhysics;
    }
    return m;
  }

  const validChain = {
    id: "lockL",
    anchorDeformer: "headDeformer",
    gravity: { angle: -90, strength: 35 },
    segments: [
      {
        output: { parameter: "SegOut0", scale: 1 },
        mass: 1,
        stiffness: 10,
        damping: 4,
      },
      {
        output: { parameter: "SegOut1", scale: 1 },
        restAngle: 15,
        mass: 1,
        stiffness: 10,
        damping: 4,
      },
    ],
  };

  it("parses a valid chain and round-trips onto model.physicsChains", () => {
    const model = parseIkiModel(chainModel([validChain]));
    expect(model.physicsChains).toHaveLength(1);
    expect(model.physicsChains?.[0]).toEqual(validChain);
  });

  it("preserves restAngle omission — no default injected", () => {
    const model = parseIkiModel(chainModel([validChain]));
    // seg[0] has no restAngle authored
    expect(model.physicsChains?.[0].segments[0].restAngle).toBeUndefined();
    // seg[1] has restAngle: 15 authored — it must survive
    expect(model.physicsChains?.[0].segments[1].restAngle).toBe(15);
  });

  it("rejects physicsChains that is not an array", () => {
    expect(() => parseIkiModel(chainModel("bad"))).toThrow(
      /physicsChains must be an array/,
    );
  });

  it("rejects anchorDeformer that is missing or undeclared", () => {
    const c = { ...validChain, anchorDeformer: "noSuchDeformer" };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /anchorDeformer "noSuchDeformer" must reference a declared matrix deformer/,
    );
  });

  it("rejects anchorDeformer pointing at a warp deformer", () => {
    // faceWarp is a warp deformer; anchoring to it should be rejected
    const faceWarp = {
      kind: "warp",
      id: "faceWarp",
      grid: {
        cols: 1,
        rows: 1,
        points: [-1, 1, 1, 1, -1, -1, 1, -1],
      },
    };
    const c = { ...validChain, anchorDeformer: "faceWarp" };
    expect(() =>
      parseIkiModel(chainModel([c], { extraDeformers: [faceWarp] })),
    ).toThrow(
      /anchorDeformer "faceWarp" must reference a declared matrix deformer/,
    );
  });

  it("rejects segments with length 0", () => {
    const c = { ...validChain, segments: [] };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /segments must be non-empty/,
    );
  });

  it("rejects a segment output.parameter that is not declared", () => {
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "Undeclared", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /output\.parameter "Undeclared" is not a declared parameter/,
    );
  });

  it("rejects a chain segment output that duplicates a flat physics[] output", () => {
    const flatRig = {
      id: "flatRig",
      input: { parameter: "AngleX", weight: 1 },
      output: { parameter: "SegOut0", scale: 1 },
      mass: 1,
      stiffness: 80,
      damping: 10,
    };
    // SegOut0 is already used by flatRig; chain's seg[0] also writes SegOut0
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
        {
          output: { parameter: "SegOut1", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() =>
      parseIkiModel(chainModel([c], { flatPhysics: [flatRig] })),
    ).toThrow(/is already an output of another physics rig/);
  });

  it("rejects a chain segment output that equals a physics input param", () => {
    // flatRig uses AngleX as its input; a chain segment that outputs AngleX
    // would be a feedback loop
    const flatRig = {
      id: "flatRig",
      input: { parameter: "AngleX", weight: 1 },
      output: { parameter: "SegOut1", scale: 1 },
      mass: 1,
      stiffness: 80,
      damping: 10,
    };
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "AngleX", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() =>
      parseIkiModel(chainModel([c], { flatPhysics: [flatRig] })),
    ).toThrow(/feedback loops are not supported/);
  });

  it("rejects a chain segment output that drives a param in the anchorDeformer's bindings", () => {
    // headDeformer has a binding on AngleX; chain seg[0] outputs AngleX → feedback
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "AngleX", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() =>
      parseIkiModel(
        chainModel([c], {
          deformerBindings: [
            { parameter: "AngleX", channel: "rotate", from: -30, to: 30 },
          ],
        }),
      ),
    ).toThrow(/feeds its own anchor deformer chain \(feedback\)/);
  });

  it("rejects a chain segment output that drives a warp ancestor of the anchorDeformer", () => {
    // headDeformer rides bodyWarp, whose grid follows AngleX → AngleX turns the
    // anchor, so a segment writing AngleX is feedback.
    const bodyWarp = {
      kind: "warp",
      id: "bodyWarp",
      grid: { cols: 1, rows: 1, points: [-10, 10, 10, 10, -10, -10, 10, -10] },
      warps: [
        {
          parameter: "AngleX",
          keyforms: [
            { value: -30, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
            { value: 30, offsets: [0, 2, 0, -2, 0, 0, 0, 0] },
          ],
        },
      ],
    };
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "AngleX", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    const m = chainModel([c]);
    m.deformers = [
      bodyWarp,
      { id: "headDeformer", parent: "bodyWarp", pivot: { x: 0, y: 0 } },
    ];
    expect(() => parseIkiModel(m)).toThrow(
      /feeds its own anchor deformer chain \(feedback\)/,
    );
  });

  it("rejects a chain segment output that drives the second grid warp of an anchor ancestor", () => {
    // The feedback walk must read every warps entry, not just warps[0].
    const bodyWarp = {
      kind: "warp",
      id: "bodyWarp",
      grid: { cols: 1, rows: 1, points: [-10, 10, 10, 10, -10, -10, 10, -10] },
      warps: [
        {
          parameter: "SegOut1",
          keyforms: [
            { value: -30, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
            { value: 30, offsets: [0, 1, 0, -1, 0, 0, 0, 0] },
          ],
        },
        {
          parameter: "AngleX",
          keyforms: [
            { value: -30, offsets: [0, 0, 0, 0, 0, 0, 0, 0] },
            { value: 30, offsets: [0, 2, 0, -2, 0, 0, 0, 0] },
          ],
        },
      ],
    };
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "AngleX", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    const m = chainModel([c]);
    m.deformers = [
      bodyWarp,
      { id: "headDeformer", parent: "bodyWarp", pivot: { x: 0, y: 0 } },
    ];
    expect(() => parseIkiModel(m)).toThrow(
      /feeds its own anchor deformer chain \(feedback\)/,
    );
  });

  it("rejects a duplicate chain id (also rejects chain id == flat rig id)", () => {
    const c1 = {
      ...validChain,
      id: "lockL",
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    const c2 = {
      ...validChain,
      id: "lockL",
      segments: [
        {
          output: { parameter: "SegOut1", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c1, c2]))).toThrow(
      /duplicates an earlier physics rig id/,
    );
  });

  it("rejects a chain id that collides with a flat rig id", () => {
    const flatRig = {
      id: "lockL",
      input: { parameter: "AngleX", weight: 1 },
      output: { parameter: "SegOut1", scale: 1 },
      mass: 1,
      stiffness: 80,
      damping: 10,
    };
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() =>
      parseIkiModel(chainModel([c], { flatPhysics: [flatRig] })),
    ).toThrow(/duplicates an earlier physics rig id/);
  });

  it("rejects mass <= 0 in a segment", () => {
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 0,
          stiffness: 10,
          damping: 4,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(/\.mass must be > 0/);
  });

  it("rejects stiffness < 0 in a segment", () => {
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: -1,
          damping: 4,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /\.stiffness must be >= 0/,
    );
  });

  it("allows stiffness === 0 in a segment (pure gravity-hang)", () => {
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 0,
          damping: 4,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c]))).not.toThrow();
  });

  it("rejects damping < 0 in a segment", () => {
    const c = {
      ...validChain,
      segments: [
        {
          output: { parameter: "SegOut0", scale: 1 },
          mass: 1,
          stiffness: 10,
          damping: -1,
        },
      ],
    };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /\.damping must be >= 0/,
    );
  });

  it("rejects gravity.strength < 0", () => {
    const c = { ...validChain, gravity: { angle: -90, strength: -1 } };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /gravity\.strength must be >= 0/,
    );
  });

  it("rejects non-finite gravity.angle (NaN representative)", () => {
    const c = { ...validChain, gravity: { angle: NaN, strength: 35 } };
    expect(() => parseIkiModel(chainModel([c]))).toThrow(
      /gravity\.angle must be a finite number/,
    );
  });
});

describe("parseIkiModel — part warp2d", () => {
  // One triangle: 3 vertices, 6 offset components.
  const tri = () => ({
    vertices: [0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
  });
  const goodWarp2d = () => ({
    parameter: "ParamX",
    parameterY: "ParamY",
    valuesX: [0, 1],
    valuesY: [0, 1],
    keyforms2d: [0, 1, 2, 3].map((k) => ({
      offsets: [k, 0, 0, k, 0, 0],
    })),
  });
  function partModel(
    partExtra: object = {},
    parameters: object[] = [
      { id: "ParamX", min: 0, max: 1, default: 0 },
      { id: "ParamY", min: 0, max: 1, default: 0 },
    ],
  ) {
    return {
      version: IKI_FORMAT_VERSION,
      name: "p2d",
      canvas: { width: 100, height: 100 },
      parameters,
      parts: [
        {
          id: "eye",
          color: [1, 1, 1, 1],
          width: 1,
          height: 1,
          order: 0,
          transform: { x: 0, y: 0 },
          mesh: tri(),
          ...partExtra,
        },
      ],
    };
  }

  it("accepts a warp2d on a mesh part and returns it intact", () => {
    const model = parseIkiModel(partModel({ warp2d: goodWarp2d() }));
    expect(model.parts[0].warp2d).toEqual(goodWarp2d());
  });

  it("accepts warp2d beside a 1D warp on the same parameter (they sum)", () => {
    const warps = [
      {
        parameter: "ParamX",
        keyforms: [
          { value: 0, offsets: [0, 0, 0, 0, 0, 0] },
          { value: 1, offsets: [1, 1, 1, 1, 1, 1] },
        ],
      },
    ];
    const model = parseIkiModel(partModel({ warps, warp2d: goodWarp2d() }));
    expect(model.parts[0].warps).toEqual(warps);
    expect(model.parts[0].warp2d).toEqual(goodWarp2d());
  });

  it("a part without warp2d parses with no warp2d key", () => {
    const model = parseIkiModel(partModel());
    expect("warp2d" in model.parts[0]).toBe(false);
  });

  it("accepts warps2d, a list beside warp2d, and partWarps2d reads them all", () => {
    const other = {
      ...goodWarp2d(),
      parameter: "ParamY",
      parameterY: "ParamX",
    };
    const [part] = parseIkiModel(
      partModel({ warp2d: goodWarp2d(), warps2d: [other] }),
    ).parts;
    expect(part.warps2d).toEqual([other]);
    expect(partWarps2d(part)).toEqual([goodWarp2d(), other]);
    const [alone] = parseIkiModel(partModel({ warps2d: [other] })).parts;
    expect(partWarps2d(alone)).toEqual([other]);
    const [bare] = parseIkiModel(partModel()).parts;
    expect("warps2d" in bare).toBe(false);
    expect(partWarps2d(bare)).toEqual([]);
  });

  it("refuses warps2d that is no list, has no mesh, or holds a bad entry", () => {
    expect(() => parseIkiModel(partModel({ warps2d: goodWarp2d() }))).toThrow(
      /parts\[0\]\.warps2d must be an array/,
    );
    const meshless = partModel({ warps2d: [goodWarp2d()] });
    delete (meshless.parts[0] as { mesh?: unknown }).mesh;
    expect(() => parseIkiModel(meshless)).toThrow(
      /parts\[0\]\.warps2d requires a mesh/,
    );
    const short = goodWarp2d();
    short.keyforms2d[2] = { offsets: [0, 0] };
    expect(() =>
      parseIkiModel(partModel({ warps2d: [goodWarp2d(), short] })),
    ).toThrow(
      /parts\[0\]\.warps2d\[1\]\.keyforms2d\[2\]\.offsets length must equal/,
    );
  });

  it("refuses warp2d on a part without a mesh", () => {
    const input = partModel({ warp2d: goodWarp2d() });
    delete (input.parts[0] as { mesh?: unknown }).mesh;
    expect(() => parseIkiModel(input)).toThrow(
      /parts\[0\]\.warp2d requires a mesh/,
    );
  });

  it("refuses offsets that do not match the mesh vertices", () => {
    const w = goodWarp2d();
    w.keyforms2d[2] = { offsets: [0, 0] };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.keyforms2d\[2\]\.offsets length must equal mesh\.vertices length/,
    );
  });

  it("refuses a missing entry (a sparse array) in keyforms2d, a stop list or an offsets list", () => {
    const hole = (a: unknown[], i: number) => {
      delete a[i];
      return a;
    };
    const keyformHole = goodWarp2d();
    hole(keyformHole.keyforms2d, 1);
    expect(() => parseIkiModel(partModel({ warp2d: keyformHole }))).toThrow(
      /parts\[0\]\.warp2d\.keyforms2d\[1\] must be an object/,
    );
    const xHole = goodWarp2d();
    hole(xHole.valuesX, 0);
    expect(() => parseIkiModel(partModel({ warp2d: xHole }))).toThrow(
      /parts\[0\]\.warp2d\.valuesX\[0\] must be a finite number/,
    );
    const yHole = goodWarp2d();
    hole(yHole.valuesY, 1);
    expect(() => parseIkiModel(partModel({ warp2d: yHole }))).toThrow(
      /parts\[0\]\.warp2d\.valuesY\[1\] must be a finite number/,
    );
    const offsetHole = goodWarp2d();
    hole(offsetHole.keyforms2d[2].offsets, 4);
    expect(() => parseIkiModel(partModel({ warp2d: offsetHole }))).toThrow(
      /parts\[0\]\.warp2d\.keyforms2d\[2\]\.offsets\[4\] must be a finite number/,
    );
  });

  it("reads the checked indices, not the array's iterator", () => {
    const short = <T>(a: T[]): T[] => {
      Object.defineProperty(a, Symbol.iterator, {
        value: function* () {
          yield a[0];
        },
      });
      return a;
    };
    const keyforms = goodWarp2d();
    short(keyforms.keyforms2d);
    const parsed = parseIkiModel(partModel({ warp2d: keyforms }));
    expect(parsed.parts[0].warp2d!.keyforms2d).toHaveLength(4);

    const bad = goodWarp2d();
    short(bad.valuesX);
    bad.valuesX[1] = Number.NaN;
    expect(() => parseIkiModel(partModel({ warp2d: bad }))).toThrow(
      /parts\[0\]\.warp2d\.valuesX\[1\] must be a finite number/,
    );
  });

  it("refuses a missing offsets entry on a deformer's warp2d too (the parser is shared)", () => {
    const input = modelWith2DWarp();
    const kf = (
      input.deformers[0] as { warp2d: { keyforms2d: { offsets: unknown[] }[] } }
    ).warp2d.keyforms2d[3];
    delete kf.offsets[5];
    expect(() => parseIkiModel(input)).toThrow(
      /warp2d\.keyforms2d\[3\]\.offsets\[5\] must be a finite number/,
    );
  });

  it("refuses an undeclared parameter", () => {
    const w = { ...goodWarp2d(), parameter: "Nope" };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.parameter "Nope" is not a declared parameter/,
    );
  });

  it("refuses an undeclared parameterY", () => {
    const w = { ...goodWarp2d(), parameterY: "Nope" };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.parameterY "Nope" is not a declared parameter/,
    );
  });

  it("refuses the same parameter on both axes", () => {
    const w = { ...goodWarp2d(), parameterY: "ParamX" };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.parameter and parts\[0\]\.warp2d\.parameterY must be different/,
    );
  });

  it("refuses a stop outside its parameter's range", () => {
    const w = { ...goodWarp2d(), valuesY: [0, 2] };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.valuesY\[1\] 2 is outside parameter "ParamY"/,
    );
  });

  it("refuses non-ascending stops", () => {
    const w = { ...goodWarp2d(), valuesX: [1, 0] };
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.valuesX must be strictly ascending/,
    );
  });

  it("refuses a wrong keyforms2d count", () => {
    const w = goodWarp2d();
    w.keyforms2d.pop();
    expect(() => parseIkiModel(partModel({ warp2d: w }))).toThrow(
      /parts\[0\]\.warp2d\.keyforms2d length 3 must equal valuesX\.length \* valuesY\.length = 4/,
    );
  });
});
