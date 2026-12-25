// The questionnaire: steps, questions, and which industry or task makes a question matter more.
// Rules live in engine.js. A question id is also its key in the page address, so keep ids stable.
//   apps     show the question only for these applications (see appOf). Left out = always shown
//   when     extra condition on the answers
//   label/help may be one text, or one per application with a "default"

export const INDUSTRIES = [
  ["automotive", "Automotive"], ["electronics", "Electronics"], ["food", "Food and beverage"], ["pharma", "Pharma and medical"],
  ["metal", "Metal and machining"], ["print", "Paper, film and textiles"], ["logistics", "Logistics and warehousing"], ["other", "Another industry"],
].map(([id, label]) => ({ id, label }));

/** app: which calculation in calc.js answers the task. null = ask one more question. */
export const TASKS = [
  { id: "defect", label: "Find scratches, dirt or defects", app: "2d" },
  { id: "presence", label: "Check that parts are present and correct", app: "2d" },
  { id: "measure", label: "Measure size or position", app: "2d" },
  { id: "text", label: "Read printed text or dates", app: "2d" },
  { id: "code", label: "Read barcodes or 2D codes", app: "code" },
  { id: "height", label: "Measure height, flatness or volume", app: "3d" },
  { id: "guide", label: "Guide a robot to parts lying flat", app: "2d" },
  { id: "bin", label: "Pick parts from a bin or pile", app: "3d" },
  { id: "other", label: "Something else", app: null },
];

/** The application the answers point to: "2d", "code", "line", "3d", or null when it isn't clear yet. */
export function appOf(a) {
  const app = TASKS.find((t) => t.id === a.task)?.app ?? (a.task === "other" ? { flat: "2d", height: "3d" }[a.view] ?? null : null);
  if (app === "code" || app === "3d") return app;
  return a.motion === "endless" ? "line" : app;
}

const opts = (rows) => rows.map(([id, label, hint]) => ({ id, label, hint }));
const moves = (a) => a.motion !== "still";

export const STEPS = [
  {
    id: "job", title: "The job", intro: "Start with what the camera has to do. Skip anything you don't know yet.",
    questions: [
      { id: "ind", type: "choice", label: "Which industry is it for?", options: INDUSTRIES, help: "This only highlights the questions that often decide it. It never removes a camera." },
      { id: "task", type: "choice", label: "What should the camera do?", options: TASKS },
      { id: "view", type: "choice", label: "What do you need from the image?", when: (a) => a.task === "other", options: opts([["flat", "A normal flat picture"], ["height", "Height or shape as well", "Needs a 3D sensor"]]) },
      { id: "motion", type: "choice", label: "How does the part pass the camera?", options: opts([
        ["still", "It stands still", "Or stops for the picture"], ["moving", "Single parts move past", "For example on a conveyor"],
        ["endless", "Endless material", "Film, paper, fabric, metal strip"],
      ]) },
    ],
  },
  {
    id: "view", title: "What it sees", intro: "Two numbers decide most of the choice: how large the area is, and how small the detail is.",
    questions: [
      { id: "w", type: "number", unit: "mm", label: { default: "Width of the area to see", line: "Width of the material", "3d": "Width of the part or bin" },
        help: { default: "Add some room if the part isn't always in the same place.", line: "Edge to edge, with some room for drift." } },
      { id: "h", type: "number", unit: "mm", apps: ["2d", "code", "3d"], label: { default: "Height of the area to see", code: "Height of the area, along the movement", "3d": "Length of the part or bin" },
        help: { default: "Leave it empty to use the camera's own picture shape.", "3d": "Used for 3D snapshot cameras. Laser profilers build the length by moving." } },
      { id: "feat", type: "number", unit: "mm", apps: ["2d", "line", "3d"], label: "Smallest detail that matters",
        help: "The smallest scratch, gap or edge step you must catch. For text, use the thinnest stroke. Asking for less than you need removes good cameras.",
        matters: { electronics: "Small pads and pins often make this the deciding number.", measure: "Counted with 5 pixels across the detail instead of 3, because measuring needs more than spotting." } },
      { id: "codes", type: "multi", apps: ["code"], label: "Which codes must it read?", options: opts([["1d", "Barcode", "Lines, such as EAN or Code 128"], ["dm", "Data Matrix"], ["qr", "QR code"]]),
        matters: { automotive: "Codes marked straight into metal are harder to read. Ask the maker for a test.", pharma: "Medicine packs often carry a Data Matrix code." } },
      { id: "mod", type: "number", unit: "mm", apps: ["code"], label: "Smallest bar or square in the code", help: "The width of one narrow bar, or of one small square. 0.25 to 0.5 mm is typical for printed labels, but measure yours." },
      { id: "clen", type: "number", unit: "mm", apps: ["code"], when: moves, label: "Length of the code along the movement" },
      { id: "ht", type: "number", unit: "mm", apps: ["3d"], label: "Height difference to cover", help: "From the lowest to the highest point it must measure." },
      { id: "z", type: "number", unit: "µm", apps: ["3d"], label: "Smallest height step that matters", help: "1000 µm is 1 mm." },
    ],
  },
  {
    id: "speed", title: "Speed and distance", intro: "Fast parts need short exposures and strong light. Distance decides the lens, or the 3D sensor.",
    questions: [
      { id: "v", type: "number", unit: "mm/s", when: moves, label: "Speed of the part or material", help: "1 m/min is about 17 mm/s." },
      { id: "ppm", type: "number", unit: "per min", apps: ["2d", "code", "3d"], label: { default: "Parts per minute", code: "Codes per minute" }, help: "Taken as one picture per part.",
        matters: { food: "Packing lines are often fast. Use the peak rate, not the average.", logistics: "Use the peak rate, not the average." } },
      { id: "wd", type: "number", unit: "mm", label: "Distance from camera to part", help: { default: "Used to estimate the lens. Leave it empty if you can still choose.", "3d": "From the sensor to the highest point. Leave it empty if you can still choose." },
        matters: { bin: "The robot and gripper need room under the sensor." } },
    ],
  },
  {
    id: "scene", title: "Surface and surroundings", intro: "Surface and light often decide more than the camera does.",
    questions: [
      { id: "surf", type: "multi", label: "What is the surface like?", options: opts([["matt", "Matt, easy to see"], ["shiny", "Shiny or metallic"], ["clear", "Transparent"], ["dark", "Dark or black"]]),
        help: "This changes the advice on lighting. It never removes a camera.", matters: { metal: "Machined metal reflects, so plan the lighting first." } },
      { id: "col", type: "choice", apps: ["2d", "line"], label: "Does colour tell good from bad?", options: opts([["yes", "Yes, it must see colour"], ["no", "No, shades of grey are enough", "Finer detail, needs less light"]]),
        matters: { food: "Ripeness, burn marks and wrong ingredients often need colour." } },
      { id: "spec", type: "choice", apps: ["2d", "line"], label: "Is it something a normal camera can't show?", options: opts([
        ["none", "No, you can see it by eye"], ["swir", "Moisture, or inside silicon", "Short-wave infrared, SWIR"], ["uv", "Needs ultraviolet light", "UV camera"], ["pol", "Glare, or stress in clear parts", "Polarisation camera"],
      ]) },
      { id: "wet", type: "choice", label: "What will get on the camera?", options: opts([
        ["dry", "Nothing, dry and clean"], ["splash", "Dust or splashes", "IP54 or better"], ["jets", "Water or coolant jets", "IP65 to IP67"], ["washdown", "Hot high-pressure cleaning", "IP69K"],
      ]), matters: { food: "Ask how the line is cleaned, and with which chemicals.", metal: "Coolant mist settles on the lens window." } },
    ],
  },
  {
    id: "connect", title: "Connection", intro: "Decide where the picture is judged, then how the result reaches your machine.",
    questions: [
      { id: "proc", type: "choice", apps: ["2d", "code"], label: "Where should the picture be processed?", options: opts([
        ["inside", "Inside the camera", "Smart camera or code reader. Quicker to set up"], ["pc", "On a separate PC", "More power and free choice of software"], ["any", "I don't know yet"],
      ]) },
      { id: "link", type: "multi", label: "Which connections can you use?", help: "Pick all that are possible. A camera needs only one of them.", options: opts([
        ["usb", "USB", "Any PC, short cable"], ["eth", "Standard Ethernet", "Up to 1 Gbit/s, long cable"], ["fast", "Faster Ethernet", "2.5 Gbit/s and up, needs a matching port"], ["grab", "CoaXPress or Camera Link", "Needs a frame grabber card"],
      ]) },
      { id: "cab", type: "number", unit: "m", label: "Cable length to the PC or cabinet" },
      { id: "net", type: "multi", label: "Must it talk to a PLC directly?", help: "For smart cameras, code readers and 3D sensors. With a PC camera, the PC talks to the PLC.",
        options: opts([["PROFINET", "PROFINET"], ["EtherNet/IP", "EtherNet/IP"], ["IO-Link", "IO-Link"], ["RS-232", "RS-232"]]), matters: { automotive: "Plants usually fix the network standard in advance." } },
    ],
  },
];

export const QUESTIONS = STEPS.flatMap((s) => s.questions);
const byId = new Map(QUESTIONS.map((q) => [q.id, q]));
export const question = (id) => byId.get(id);

/** Before the application is known, questions are worded for a normal 2D picture. */
export const isShown = (q, a) => (!q.apps || q.apps.includes(appOf(a) ?? "2d")) && (!q.when || q.when(a));
export const textFor = (t, a) => (t && typeof t === "object" ? t[appOf(a)] ?? t.default : t);

/** Only the answers that still apply. Changing the task hides questions, but keeps what was typed. */
export const activeAnswers = (a) => Object.fromEntries(QUESTIONS.filter((q) => a[q.id] !== undefined && isShown(q, a)).map((q) => [q.id, a[q.id]]));

/** Read one raw text value. Returns undefined when it is empty or not usable. */
export function parseAnswer(q, raw) {
  const s = String(raw ?? "").trim();
  if (!s) return undefined;
  if (q.type === "number") {
    const n = Number(s.replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }
  const valid = s.split(",").filter((v) => q.options.some((o) => o.id === v));
  return q.type === "multi" ? (valid.length ? [...new Set(valid)] : undefined) : valid[0];
}
export function readAnswers(params) {
  const a = {};
  for (const q of QUESTIONS) { const v = parseAnswer(q, params.get(q.id)); if (v !== undefined) a[q.id] = v; }
  return a;
}
export function writeAnswers(a) {
  const p = new URLSearchParams();
  for (const q of QUESTIONS) if (a[q.id] !== undefined) p.set(q.id, Array.isArray(a[q.id]) ? a[q.id].join(",") : a[q.id]);
  return p.toString();
}

/** Notes for a question that matters more in the chosen industry or task. */
export const mattersFor = (q, a) => [a.ind, a.task].filter((id) => id && q.matters?.[id]).map((id) => ({
  who: (INDUSTRIES.find((x) => x.id === id) ?? TASKS.find((x) => x.id === id)).label, text: q.matters[id],
}));

/** One answer as text, for the summary. */
export const answerText = (q, v) => (q.type === "number" ? `${v} ${q.unit}` : [].concat(v).map((id) => q.options.find((o) => o.id === id)?.label ?? id).join(", "));
