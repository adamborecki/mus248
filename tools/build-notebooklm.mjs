#!/usr/bin/env node
// Builds /notebooklm/: one static page (and a .md twin) holding the whole course as plain text,
// to hand to NotebookLM (or any other AI study tool) as a single source.
//
//   node tools/build-notebooklm.mjs
//
// NotebookLM reads a URL's HTML and does not run JavaScript, so unlike the rest of the site this
// page cannot be rendered in the browser from Markdown. It is generated and committed. Re-run this
// after lectures, activities, or the question bank change; the page prints the day it was built.
//
// What goes in: the final exam page, every delivered MUS 248 lecture (student view: no 🙈 slides,
// no instructor notes, follow-along blanks filled in, refresher questions with answers), every
// study card and non-draft quiz question on an active skill with its answer, and every activity,
// checklist, and reference page. What stays out: quiz access codes, hidden/unscheduled and guest
// lectures, inactive skills, draft and deleted questions, photos, and frontmatter.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const LETTERS = "abcdefgh";

// ---------- Markdown cleaning ----------

function body(md) {
  return md.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/g, "");
}

// Links become their text, images their alt text, answer ticks become words.
function inline(line) {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => (alt.trim() ? `(Photo: ${alt.trim()})` : ""))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}

function answers(line) {
  let m = line.match(/^(\s*)-\s*✅\s*([a-h]\).*)$/u);
  if (m) return `${m[1]}- ${m[2]} ← CORRECT ANSWER`;
  return line.replace(/^✅\s*\*\*Answer\.\*\*/u, "**Answer and main point:**");
}

// Shift headings down so a document's own ## sits under the page's section headings.
function shift(md, by) {
  let fence = false;
  return md
    .split("\n")
    .map((l) => {
      if (/^```/.test(l)) fence = !fence;
      if (fence) return l;
      const m = l.match(/^(#{1,6})\s+(.*)$/);
      return m ? `${"#".repeat(Math.min(6, m[1].length + by))} ${m[2]}` : l;
    })
    .join("\n");
}

function clean(md) {
  let fence = false;
  return body(md)
    .split("\n")
    .map((l) => {
      if (/^```/.test(l)) fence = !fence;
      return fence ? l : answers(inline(l));
    })
    .join("\n")
    .replace(/==([^=|]+?)(?:\|[^=]*?)?==/g, "$1") // follow-along blanks, which can wrap a line
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Student view of a lecture: drop 🙈 slides/sections, 🧑‍🏫 notes, the 🤖 AI-use note, and the
// Announcements section (homework housekeeping, "see Canvas").
function lectureStudentView(md) {
  const out = [];
  let fence = false;
  let hideLevel = 0; // heading level of the hidden block we're inside, 0 = none
  let inNote = false;
  for (const l of body(md).split("\n")) {
    if (/^```/.test(l)) fence = !fence;
    if (!fence) {
      const h = l.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        inNote = false;
        const level = h[1].length;
        if (hideLevel && level <= hideLevel) hideLevel = 0;
        if (!hideLevel && (/^(?:\d+\.\s+)?🙈/u.test(h[2]) || /^📣\s*Announcements/u.test(h[2]))) hideLevel = level;
      }
      if (hideLevel) continue;
      if (/^>\s*(🧑‍🏫|🤖)/u.test(l)) { inNote = true; continue; }
      if (inNote) { if (/^>/.test(l)) continue; inNote = false; }
    } else if (hideLevel) continue;
    out.push(l);
  }
  return out.join("\n");
}

// ---------- Gather ----------

const today = new Date().toISOString().slice(0, 10);
const parts = [];
const add = (s) => parts.push(s.trim());

const lectures = json("data/lectures.json");
const lectureList = (Array.isArray(lectures) ? lectures : lectures.lectures)
  .filter((l) => l.status === "delivered" && !l.guest && !l.hidden && !l.hiddenUntil && l.date)
  .sort((a, b) => a.date.localeCompare(b.date));
const lectureById = Object.fromEntries(lectureList.map((l) => [l.id, l]));

const curriculum = json("quiz/data/curriculum.json");
const bank = json("quiz/data/questions.json");
const deck = json("quiz/data/study-deck.json");
const sources = json("quiz/data/skill-sources.json").skills;
const catalog = json("data/activities.json");
const activities = (Array.isArray(catalog) ? catalog : catalog.activities).filter((a) => a.contentFile);
const quizActivities = Object.fromEntries(curriculum.activities.map((a) => [a.id, a.label]));

add(`# MUS 248 complete study source

Built ${today} from the MUS 248 course site (Chapman, Fall 2026: live sound, recording, video capture, and gig workflows for student A/V staff). This one page holds the whole course as plain text so an AI study tool can build a study guide or audio overview from it.

**How this page is organized**

1. **The final exam**: what is known about it.
2. **How quizzes are scored**, since the final runs on the same quiz engine.
3. **Lectures**: every lecture delivered this semester, in order, with the follow-along blanks filled in and each lecture's refresher questions and answers.
4. **Quiz skills, study cards, and question bank**: every skill the quiz engine can ask about, the study card for it, and every question with its correct answer and the reason. The final is drawn from this bank.
5. **Activities, gig checklists, and reference pages**: the hands-on procedures the lectures and questions refer to.

**Notes for whoever (or whatever) is making the study guide**

- Skills marked **Core** are the graded ones on weekly quizzes; **Practice** skills are asked but were not yet graded. Give Core skills the most time.
- In question lists, the line marked "Correct answer" is right; the other choices are the wrong answers students are tempted by, which are worth explaining.
- Exactly what the final covers had not been announced when this was built. The last lecture with new material eligible for the final was November 16.
- Room names: Salmon is Salmon Recital Hall; BH and OH are campus buildings (BH 109 is the choir room, OH B01 the classroom); Musco is the Musco Center for the Arts; COB is Chapman on Broadway. The X32 is the Behringer X32 mixer; SGK is the Standard Gear Kit.`);

// 1. Final
add(`# Part 1: The final exam\n\n${shift(clean(read("content/performance-evals/final.md")), 0)}`);

// 2. Scoring
const s = curriculum.scoring;
add(`# Part 2: How quizzes are scored

- Each weekly quiz is multiple choice on the course's quiz engine, opened with an access code given in class.
- A quiz is worth ${curriculum.target_total_points} points: ${s.participation_points} for taking it, and ${s.correct_points} for correct answers on the graded set.
- The graded set is ${curriculum.targets.graded_questions} verified questions on Core skills.
- Bonus questions are extra credit only: ${s.bonus_per_correct} each, up to ${s.bonus_max}. A missed bonus question costs nothing.
- Practice skills are asked without counting against the score; a lecture's skills are Practice the week after it is taught and move to Core once their questions are verified.
- The quiz adapts: it carries each student's history forward through a state code they paste in from the previous week, so questions a student missed come back.
- ${Object.keys(curriculum.quizzes).length} weekly quizzes were given this semester.`);

// 3. Lectures
add(`# Part 3: Lectures\n\n${lectureList.map((l) => `- Class ${l.lecture}, Week ${l.week}, ${l.date}: ${l.title}`).join("\n")}`);
for (const l of lectureList) {
  let md;
  try { md = read(`content/lectures/${l.id}.md`); } catch { continue; }
  const text = clean(lectureStudentView(md));
  add(`## Lecture ${l.lecture} (Week ${l.week}, ${l.date}): ${l.title}\n\n${shift(text, 1)}`);
}

// 4. Quiz bank
const skillNames = bank.skills;
const status = curriculum.skills;
const lectureOrder = Object.fromEntries(lectureList.map((l, i) => [l.id, i]));
const sourceOf = (skill) => {
  const src = sources[skill] || {};
  if (src.lecture && lectureById[src.lecture]) {
    const l = lectureById[src.lecture];
    return { order: lectureOrder[l.id], label: `Lecture ${l.lecture}: ${l.title}` };
  }
  if (src.activity) return { order: 900, label: `Activity: ${quizActivities[src.activity] || src.activity}` };
  return { order: 999, label: "" };
};
const skills = Object.keys(status)
  .filter((k) => status[k] !== "inactive")
  .map((k, i) => ({ id: k, i, ...sourceOf(k) }))
  .sort((a, b) => a.order - b.order || a.i - b.i);

const count = (st) => skills.filter((k) => status[k.id] === st).length;
let quizMd = `# Part 4: Quiz skills, study cards, and question bank

${skills.length} active skills: ${count("core")} Core and ${count("practice")} Practice. They are listed in the order they were taught.\n`;
let nQuestions = 0;
for (const k of skills) {
  const cards = deck.cards.filter((c) => c.skill === k.id);
  const qs = bank.questions.filter((q) => q.skill === k.id && !q.draft && !q.deleted);
  if (!cards.length && !qs.length) continue;
  quizMd += `\n## Skill: ${skillNames[k.id] || k.id} (${status[k.id] === "core" ? "Core" : "Practice"})\n\n`;
  if (k.label) quizMd += `Taught in ${k.label}.\n\n`;
  for (const c of cards) quizMd += `- **Study card: ${c.front}.** ${c.back}\n`;
  for (const q of qs) {
    nQuestions++;
    quizMd += `\n**Question.** ${q.prompt}\n\n`;
    quizMd += q.choices.map((c, i) => `- ${LETTERS[i]}) ${c}`).join("\n");
    quizMd += `\n\n**Correct answer:** ${LETTERS[q.answer_index]}) ${q.choices[q.answer_index]}\n\n`;
    if (q.explanation) quizMd += `**Why:** ${q.explanation}\n`;
  }
}
add(quizMd);

// 5. Activities
const typeLabel = (a) => (a.type === "checklist" ? (a.kind === "reset" ? "Reset checklist" : "Checklist") : a.type === "reference" ? "Reference" : "Activity");
add(`# Part 5: Activities, gig checklists, and reference pages\n\n${activities.map((a) => `- ${typeLabel(a)}: ${a.title}`).join("\n")}`);
for (const a of activities) {
  const text = clean(read(`content/activities/${a.contentFile}.md`));
  const meta = [a.family && `Part of: ${a.family}`, a.time && `Time: ${a.time}`, a.group && `Group size: ${a.group}`].filter(Boolean).join(" · ");
  add(`## ${typeLabel(a)}: ${a.title}\n\n${meta ? meta + "\n\n" : ""}${shift(text, 1)}`);
}

const markdown = parts.join("\n\n") + "\n";

// ---------- Safety: nothing private leaves the repo's own rules ----------

for (const q of Object.values(curriculum.quizzes)) {
  if (q.access_code && markdown.includes(q.access_code)) {
    throw new Error(`Refusing to write: quiz access code for ${q.label} appears in the output.`);
  }
}

// ---------- Markdown -> plain static HTML ----------

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const span = (t) =>
  esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");

function toHtml(md) {
  const html = [];
  const toc = [];
  let list = null; // "ul" | "ol"
  let para = [];
  let table = false;
  let n = 0;
  const closeList = () => { if (list) { html.push(`</${list}>`); list = null; } };
  const closePara = () => { if (para.length) { html.push(`<p>${span(para.join(" "))}</p>`); para = []; } };
  const closeTable = () => { if (table) { html.push("</table>"); table = false; } };
  const closeAll = () => { closePara(); closeList(); closeTable(); };
  const lines = md.split("\n");
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (/^```/.test(l)) {
      closeAll();
      const code = [];
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]);
      html.push(`<pre>${esc(code.join("\n"))}</pre>`);
      continue;
    }
    l = l.replace(/^(>\s?)+/, ""); // blockquotes read as ordinary text
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      closeAll();
      const level = h[1].length;
      const id = `s${++n}`;
      if (level <= 2) toc.push({ level, id, text: h[2] });
      html.push(`<h${level} id="${id}">${span(h[2])}</h${level}>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      closePara(); closeList();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(l)) continue;
      const cells = l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const tag = table ? "td" : "th";
      if (!table) { html.push("<table>"); table = true; }
      html.push(`<tr>${cells.map((c) => `<${tag}>${span(c)}</${tag}>`).join("")}</tr>`);
      continue;
    }
    closeTable();
    const li = l.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/);
    if (li) {
      closePara();
      const kind = li[1] ? "ul" : "ol";
      if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
      html.push(`<li>${span(li[3].replace(/^\[[ xX]\]\s*/, ""))}</li>`);
      continue;
    }
    if (!l.trim() || /^\s*(---+|\*\*\*+)\s*$/.test(l)) { closePara(); if (!l.trim()) closeList(); continue; }
    if (list && /^\s+\S/.test(l)) { // wrapped list item
      html[html.length - 1] = html[html.length - 1].replace(/<\/li>$/, ` ${span(l.trim())}</li>`);
      continue;
    }
    closeList();
    para.push(l.trim());
  }
  closeAll();
  return { html: html.join("\n"), toc };
}

const { html, toc } = toHtml(markdown);
const words = markdown.split(/\s+/).length;
const tocHtml = toc.map((t) => `<li class="l${t.level}"><a href="#${t.id}">${span(t.text)}</a></li>`).join("\n");

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<title>MUS 248 complete study source</title>
<style>
  body { font: 16px/1.55 system-ui, sans-serif; max-width: 46rem; margin: 0 auto; padding: 1rem; color: #1c1c1c; background: #fff; overflow-wrap: anywhere; }
  h1 { margin-top: 3rem; border-top: 3px solid #1c1c1c; padding-top: 1rem; }
  h2 { margin-top: 2.5rem; border-top: 1px solid #bbb; padding-top: .75rem; }
  table { border-collapse: collapse; display: block; overflow-x: auto; }
  th, td { border: 1px solid #bbb; padding: .25rem .5rem; text-align: left; vertical-align: top; }
  pre { overflow-x: auto; background: #f3f3f3; padding: .5rem; }
  nav li.l2 { margin-left: 1.25rem; font-size: .9em; }
  .built { color: #555; font-size: .9em; }
  @media (prefers-color-scheme: dark) { body { background: #16181b; color: #e6e6e6; } a { color: #8ab4f8; } pre { background: #24272b; } }
</style>
</head>
<body>
<p class="built">Generated ${today} by tools/build-notebooklm.mjs · about ${Math.round(words / 1000)},000 words · ${lectureList.length} lectures · ${nQuestions} quiz questions · ${activities.length} activities and checklists · <a href="mus248-study-source.md">same text as one Markdown file</a></p>
${html}
<h1>Contents</h1>
<nav><ul>
${tocHtml}
</ul></nav>
</body>
</html>
`;

mkdirSync(join(ROOT, "notebooklm"), { recursive: true });
writeFileSync(join(ROOT, "notebooklm/index.html"), page);
writeFileSync(join(ROOT, "notebooklm/mus248-study-source.md"), markdown);
console.log(`notebooklm/: ${words} words, ${lectureList.length} lectures, ${skills.length} skills, ${nQuestions} questions, ${activities.length} activities`);
