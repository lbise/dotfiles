---
name: Herdr app (Leo)
description: "Visual system for the Herdr desktop window and its mods: a theme picked in Settings > Look (graphite-jade by default), one accent, and coloured cells for what an agent did"
colors:
  ground: "#16181D"
  card-ground: "#1B1D24"
  surface-grey: "#272A34"
  raised-grey: "#30343F"
  rule-grey: "#2C303B"
  input-grey: "#3B404E"
  text: "#DCDDE5"
  muted-grey: "#A0A4B5"
  dim-grey: "#6B7080"
  accent: "#64D6A5"
  accent-ink: "#16181D"
  well: "#191B21"
  used-cell: "#CCCED8"
  empty-cell-rule: "#30343F"
  reply-rule: "#4C8C78"
  cell-look-blue: "#7AA2F7"
  cell-run-violet: "#BB9AF7"
  cell-edit-amber: "#E0AF68"
  cell-failed-rose: "#F7768E"
  added-green: "#9ECE6A"
typography:
  prose:
    fontFamily: "Interface font"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  message:
    fontFamily: "Interface font"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  question:
    fontFamily: "Interface font"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.5
  title:
    fontFamily: "Interface font"
    fontSize: "13px"
    fontWeight: 600
  ui:
    fontFamily: "Interface font"
    fontSize: "13px"
    fontWeight: 400
  control:
    fontFamily: "Interface font"
    fontSize: "12.5px"
    fontWeight: 400
  label:
    fontFamily: "Interface font"
    fontSize: "12px"
    fontWeight: 400
  badge:
    fontFamily: "Interface font"
    fontSize: "11px"
    fontWeight: 500
  figure:
    fontFamily: "Terminal font"
    fontSize: "12px"
    fontWeight: 400
  code:
    fontFamily: "Terminal font"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.6
  terminal:
    fontFamily: "Terminal font"
    fontSize: "16px"
    fontWeight: 400
    fontFeature: "liga 0"
rounded:
  cell: "1.5px"
  tag: "5px"
  segment: "6px"
  control: "7px"
  track: "8px"
  option: "9px"
  frame: "10px"
  panel: "12px"
  bubble: "14px"
  round: "999px"
spacing:
  cell-gap: "2px"
  work-body: "8px"
  gap: "10px"
  inset: "14px"
  gutter: "24px"
  turn: "18px"
components:
  pane-header:
    backgroundColor: "{colors.card-ground}"
    textColor: "{colors.text}"
    typography: "{typography.ui}"
    height: "46px"
    padding: "0 14px"
  header-button:
    textColor: "{colors.muted-grey}"
    rounded: "{rounded.control}"
    size: "28px"
  header-button-on:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
  view-switch:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.muted-grey}"
    rounded: "{rounded.track}"
    padding: "2px"
  view-switch-on:
    backgroundColor: "{colors.card-ground}"
    textColor: "{colors.text}"
    rounded: "{rounded.segment}"
    height: "24px"
    padding: "0 10px"
  user-bubble:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
    typography: "{typography.message}"
    rounded: "{rounded.bubble}"
    padding: "10px 14px"
    width: "560px"
  step-cell:
    backgroundColor: "{colors.cell-look-blue}"
    rounded: "{rounded.cell}"
    width: "7px"
    height: "16px"
  work-line:
    textColor: "{colors.muted-grey}"
    typography: "{typography.ui}"
    height: "34px"
  code-block:
    backgroundColor: "{colors.well}"
    textColor: "{colors.text}"
    typography: "{typography.code}"
    rounded: "{rounded.frame}"
    padding: "12px 14px"
  files-card:
    textColor: "{colors.muted-grey}"
    typography: "{typography.ui}"
    rounded: "{rounded.frame}"
  reply-box:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
    typography: "{typography.message}"
    rounded: "{rounded.bubble}"
    padding: "12px 12px 10px 14px"
  send-button:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.round}"
    size: "28px"
  send-button-idle:
    backgroundColor: "{colors.raised-grey}"
    textColor: "{colors.dim-grey}"
  picker-chip:
    textColor: "{colors.muted-grey}"
    typography: "{typography.control}"
    rounded: "{rounded.control}"
    height: "24px"
    padding: "0 8px"
  picker-chip-open:
    backgroundColor: "{colors.raised-grey}"
    textColor: "{colors.text}"
  ask-card:
    textColor: "{colors.text}"
    rounded: "{rounded.bubble}"
    padding: "14px"
  ask-option:
    textColor: "{colors.text}"
    rounded: "{rounded.option}"
    height: "36px"
    padding: "7px 10px"
  ask-option-number-picked:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.tag}"
    size: "20px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.track}"
    height: "30px"
    padding: "0 12px"
  status-bar:
    textColor: "{colors.muted-grey}"
    typography: "{typography.figure}"
    height: "34px"
    padding: "0 14px"
  settings-panel:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "14px"
    width: "228px"
  segmented-choice-on:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.segment}"
    height: "26px"
  menu:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.muted-grey}"
    rounded: "{rounded.frame}"
    padding: "4px"
  session-title:
    textColor: "{colors.text}"
    typography: "{typography.ui}"
    rounded: "{rounded.control}"
    height: "26px"
    padding: "0 6px"
  picker:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.muted-grey}"
    typography: "{typography.ui}"
    rounded: "{rounded.frame}"
    width: "560px"
  picker-row:
    textColor: "{colors.muted-grey}"
    rounded: "{rounded.segment}"
    height: "30px"
    padding: "0 8px"
  picker-switch-on:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.track}"
    width: "26px"
    height: "16px"
  step-tooltip:
    backgroundColor: "{colors.surface-grey}"
    textColor: "{colors.text}"
    typography: "{typography.figure}"
    rounded: "{rounded.control}"
    padding: "5px 9px"
---

# Design System: Herdr app (Leo)

## Overview

**Creative North Star: "The channel map"**

Herdr is the window from which Leo runs several Pi agents at once, on WSL and on the Linux boards (and natively on his Arch desktop). The window wears one theme, picked in Settings > Look; its chrome is the theme's grounds and greys, with no other hue. Colour is reserved for one job: showing what an agent did. Each tool call is one small cell, coloured by its kind, laid on one line the way a radio draws channels. A thirty-step turn is one line of thirty cells, and pointing at a cell names its step.

The chat comes first and the real terminal is one click away (the Chat | Terminal switch in every Pi pane's header). The reading column is centred and narrow enough to read for hours beside dark terminals; the answer is the loudest thing on screen, and the work behind it folds into a single "Worked for 1m 45s" line until it is doubted. Everything that can be pressed is foreground or accent, or turns so under the pointer; everything else is muted.

The sources of truth are `themes/*.json` (colours; the picked one is recorded in `settings.json`), `settings.json` (interface and terminal fonts, zoom), `layouts/leo.json` (window structure) and the mods (every size, radius and motion). Sizes are design pixels; the window renders them at the app zoom (1.2). The values in this document's front matter are graphite-jade's.

**Key Characteristics:**
- One theme for everything: the chrome, every mod, the terminals and Neovim on every machine.
- One accent (the theme's), used only on what can be pressed or what has been picked.
- Four cell colours (blue look, violet run, amber edit, rose failed), taken from the terminal's ANSI slots.
- Two fonts, both picked in Settings > Look: the interface font for words, the terminal font for figures and code.
- Flat tone layering; a shadow only under things that float.
- Small, purposeful motion: cells grow in, rows rise in, step lists open.

## Colors

Every colour is a theme colour (`theme()`), so switching the theme in Settings > Look changes the whole window at once. Hue appears only in cells, and those hues are the terminal's ANSI slots so the chat and the terminal agree.

### Themes
Six soft dark themes ship in `themes/`, each with its terminal background equal to its Neovim scheme's: **graphite-jade** (the desktop's graphite and jade, Tokyo Night's ANSI; default), **tokyonight-moon**, **kanagawa-dragon**, **gruvbox-material** (soft), **everforest** (medium) and **catppuccin-macchiato**. Each sets `canvas` and `chrome` to its deepest ground, `background` (cards, terminals) to its editor ground, then `surface`, `raised`, `border`, `input`, `muted`, `dim`, `accent` (ink: the deepest ground) and `working`/`blocked`/`done` (ANSI yellow, red, green). `themes/leo.json` is the earlier black-and-chalk look. `leo-tabs` writes the picked theme's name into `settings.json`; Neovim (`core/theme.lua`) reads it there and picks the matching scheme, on every machine that has the dotfiles.

Suggested fonts per theme (two separate picks, both in Settings > Look; `scripts/herdr-app-fonts` downloads them into `mods/leo-fonts/fonts/`): graphite-jade and tokyonight-moon: Mona Sans with MonaspiceNe or JetBrainsMono; kanagawa-dragon: IBM Plex Sans with BlexMono; gruvbox-material: Fira Sans with FiraCode; everforest: Atkinson Hyperlegible Next with AtkynsonMono; catppuccin-macchiato: Recursive with RecMonoLinear (terminal fonts are the "Nerd Font Mono" families).

### Primary
- **Accent** (`accent`): the send and stop button, the "Open Terminal" and "Answer" buttons, a picked option in Pi's question (its border and number), and the reply box's rule (the border colour mixed 45% toward the accent, `reply-rule`). Ink on it is `accent-ink`. The accent is the theme's.

### Cell colours
These are the terminal's ANSI slots (`ansi4`, `ansi5`, `ansi3`, `ansi1`), not separate theme colours, so a cell's blue is the terminal's blue.
- **Look blue** (`cell-look-blue`): read, grep, find, ls, and web fetch or search.
- **Run violet** (`cell-run-violet`): bash, powershell, code mode.
- **Edit amber** (`cell-edit-amber`): edit, write.
- **Failed rose** (`cell-failed-rose`): any step that failed, whatever its kind. A step of any other kind is a dim-grey cell.

### Status ink
- **Failed rose** also marks a failure in words: a failed step's duration, "Pi stopped with an error", the notice above the reply box when a machine did not take a command, and removed-line counts (−N).
- **Added green** (`added-green`, ANSI `ansi2`): added-line counts (+N) in the changed-files card. Nowhere else.

### Neutral
- **Ground** (`ground`, the theme's `canvas` and `chrome`): behind the cards, the sidebar and the tab bar.
- **Card ground** (`card-ground`, the theme's `background`): the chat frame, every pane header, the side panels and the terminals' own background.
- **Surface grey** (`surface-grey`): user bubbles, the reply box, the switch track, the settings panel, menus, tooltips, the label pill in a running work line; also hover on step lines and ask options.
- **Raised grey** (`raised-grey`): hover and open state of picker chips and menu rows, the idle send button, the jump-to-latest button on hover.
- **Rule grey** (`rule-grey`): every border and divider: window dividers, pane borders, the header's bottom rule, the status bar's top rule, file-card rows, the scroll thumb.
- **Input grey** (`input-grey`): the focused pane's border, the ask card's border, the jump button's ring; also the terminal selection.
- **Text** (`text`): primary text and icons.
- **Muted grey** (`muted-grey`): secondary text: the machine and folder, work lines, step verbs, durations, the status bar, unselected switch and segment labels.
- **Dim grey** (`dim-grey`): disabled ink (idle send, unchosen Answer) and the cell of an unknown step kind.
- **Well** (`well`, the card ground mixed halfway to surface): code blocks and opened step results.
- **Used cell** (`used-cell`) and **empty-cell rule** (`empty-cell-rule`): the status bar's context and usage cells, filled and outlined.

### Named Rules
**The Pressable Accent Rule.** The accent marks what can be pressed (send, stop, a primary button, the reply box) or what has been picked (an ask option). It never marks a heading, a status or a decoration. A spinner is text colour, not accent.

**The Cells Carry the Colour Rule.** Blue, violet, amber and rose mean a step's kind. Outside a cell the only hues are rose for a failure and for money about to be wasted (the cold-cache card over the reply box, a model switch's cost in the model picker), green for added lines, amber and rose on a usage figure that warns (from 70 % and 90 %, as the terminal footer), and amber on an out-of-date Pi or work machine (its machine tag in the sidebar, at 15% fill with an up arrow; a dot on the tab bar's Machines button; its row's line in Machines); everything else is a grey. Code blocks are the one exception: they are terminal text, so their syntax takes the terminal's ANSI slots the way Herdr's file viewer does (keywords `ansi5`, strings `ansi2`, functions `ansi4`, types `ansi3`, numbers and booleans `ansi1`, constants and escapes `ansi6`, comments muted).

**The Theme Owns the ANSI Rule.** Each theme brings its own ANSI palette, chosen with its Neovim scheme; the cells and code syntax borrow those slots rather than defining their own.

## Typography

**UI and prose font:** the interface font (`ui_font`, Settings > Look; Mona Sans by default). Mods never set it.
**Figures and code font:** the terminal font (`font`, Settings > Look; JetBrainsMono Nerd Font Mono by default), read live as `settings().font_family` (each mod's `mono()`), falling back to JetBrains Mono.

**Character:** a quiet grotesque for reading, a mono of the same family for anything counted, and the terminal's own face for anything that came out of a terminal. Hierarchy comes from size, weight and the muted grey, not from colour.

### Hierarchy
- **Prose** (400, 15px, 1.6): the answer's markdown, blocks 12px apart.
- **Message** (400, 15px, 1.5): user bubbles and the reply box text.
- **Question** (500, 15px, 1.5): Pi's question over its options; option labels at 14px.
- **Title** (600, 13px): "Pi" in the header, "Chat settings". The session title beside it is 13px at 500.
- **UI** (400, 13px): header row, work lines, notes, the changed-files card (its heading 500), state messages' body text. Empty and error state titles are 15px at 500.
- **Control** (400, 12.5px): picker chips, switch-style segments. The view switch uses 13px.
- **Label** (400, 12px, muted): settings section labels.
- **Badge** (500, 11px): the "Needs you" chip in a pane header.
- **Figure** (terminal font, 12px): step counts, durations, token and cost figures, the whole status bar, file paths, step lines, tooltips, option numbers. The running work line's label pill is 12.5px.
- **Code** (terminal font, 12.5px, 1.6): code blocks. Step results are 12px on an 18px line, at most 12 lines.
- **Terminal** (16px, ligatures off): the terminals.

### Named Rules
**The Figures in Mono Rule.** Anything counted or timed (steps, seconds, tokens, dollars, percentages, paths) is the terminal font so it does not jitter as it updates.

**The As Typed Rule.** Text shows what was typed: a zero-width non-joiner between sign characters stops `->` or `>=` becoming a ligature, matching the terminals' ligatures-off setting. Tabs show as four spaces.

## Layout

- **Window** (`layouts/leo.json`): no title bar; traffic lights at 12, 16. A 300px sidebar on the chrome ground (brand 46px, Agents cards above Spaces cards sharing the height equally, each scrolling on its own, from `mods/leo-sidebar/`; a 44px footer with Settings only, from the same mod; Herdr's own footer also offered Add machine, which the Machines panel covers). `layouts/leo-tickets.json` (trial) replaces both lists with one Work list (`leo-sidebar` view `work`): a card per space (a ticket space shows `#id` small before its subject, others their branch), its agents nested as 30px rows (20px program tile with its status badge, name, status in words, clock while working; raised grey on hover, raised with an input border when focused, since the card's own hover and selected grey is the surface grey; click focuses the agent, the card selects the space), its header's + opening a "New space on" menu of the machines (the shown space's checked, unreachable ones dim with their state; this computer left out on Windows), and under it the Tickets mod's "No home yet" rows, sized to fit and gone when empty. `layouts/leo-classic.json` keeps the earlier sidebar: Herdr's Spaces list grouped by machine above its Agents list, 268px and the work column (tabs 42px, then the work body; `leo` has no status line, `leo-classic` keeps Herdr's 28px one). The tab bar's side-panel toggles (Files, Diff, Usage, Tickets, Machines) are 28px icon buttons named by their tooltips. In a ticket's `#id` space a 28px chip before them (the Tickets icon and `#id` in the terminal font 12px, muted, text colour on hover) opens that ticket in the Tickets panel (also prefix `o`); a toast for a finished sanity run opens its ticket the same way. Dividers are 1px rule grey. A Files / Changes side panel (368px, 280 to 900px) stays hidden until asked for.
- **Work body:** 8px padding and an 8px gap. It is a stack of two children swapped in place: the chat panel and the active tab's terminal panes. The terminal keeps running under either.
- **Terminal panes:** 10px radius, 1px rule border (input grey when focused), 8px between panes, 14 × 12px terminal padding, and the mod's 46px header always shown.
- **Chat frame:** the same 10px radius and rule border, so both views read as one card. Top to bottom: the 46px header, the conversation, the dock (question card and reply box), the 34px status bar.
- **Reading column:** every row and the dock are centred at the reading width (760px by default; 680 or 900 in settings) with a 24px gutter each side. User bubbles sit right, at most 560px wide; everything else runs the column's width. Newest is at the bottom; scrolling up stops following and a 32px "Jump to latest" disc appears 10px above the dock.
- **Vertical rhythm:** 18px before a user message, 10px before a work line, 4px between a work line and its answer (12px when there was no work), 14px before the changed-files card, 14px above the reply box and 12px below it.
- **Status bar:** 14px inset, 10px between parts, a 1 × 12px rule between groups. When the line does not fit, words drop in a fixed order: reset times first, then usage detail (used/limit, the month-end projection) and the branch, then "of 1M", then "Context"; figures, cells and usage labels never drop. Widths are measured, not estimated: each shorter version of the line is laid out once out of sight, and the longest that fits is shown. A usage figure that warns draws its filled cells and percentage in amber (70 % and up) or rose (90 % and up); its projection takes its own tone.

### Named Rules
**The One Column Rule.** The conversation, question and reply box share one centred column. The header and status bar run full width; nothing else does.

## Elevation & Depth

Flat. Depth comes from tone: card ground, a 50% well for code, surface grey for things you wrote or can type into, raised grey for hover. Only things that float over the conversation cast the platform's large shadow (`shadow_lg`): the settings panel, the model, thinking and session menus, the slash menu and the pickers, a cell's tooltip and the jump-to-latest disc.

### Named Rules
**The Float Only Rule.** A shadow means "this is above the conversation and will go away". Cards in the conversation (code, files, question, reply box) are bordered or toned, never shadowed.

## Shapes

Soft rectangles, with radius growing with size: 1.5px cells, 5px tags and option numbers, 6px switch segments and menu rows, 7px icon buttons and chips, 8px tracks, 9px ask options and fields, 10px frames (panes, chat, code, files card, menus), 12px for the settings panel and 14px for bubbles, the reply box and the ask card. Round discs for the send button and the jump button. Borders are 1px. The hover mark on a cell is a 1px text-colour outline around it (2.5px radius).

## Components

### Pane header
- **Structure:** a 22px surface tile with the program's icon, "Pi" (600), the session title (500, truncates), then machine · folder in muted grey (home as `~`), then the trailing controls. 46px high, 14px inset, 10px gaps, rule below.
- **Session menu (chat only):** the title is a 26px chip (6px inset, 7px radius, a muted 13px chevron; "Session" in muted when the session has no name) that fills surface on hover and while open. It opens a 220px menu below it, in the menu style: New session, Resume…, Tree…, Compact, each with its icon and its slash command in muted at the right. While Pi is not idle the rows are dim and cannot be picked.
- **Same in both views:** the chat and every Pi terminal pane draw the same header, so switching views does not move it. Terminal panes add split right, split down, zoom and close (28px icon buttons, shown on hover) and an agent status: a 13px spinner while working, a "Needs you" chip (blocked colour at 15%), or a 7px dot when done. Non-Pi panes get a plain header: program name and folder.

### Chat | Terminal switch
- **Style:** a 2px-padded surface track (8px radius) holding two 24px segments (6px radius, 10px inset, a 15px icon and a 13px label).
- **States:** the shown view sits on a card-ground segment in text colour; the other is muted, turns text colour on hover, and switches on click. Choosing is remembered per session; choosing Terminal gives the terminal the keyboard.

### Header icon button
28px, 7px radius, muted icon. Hover and open: surface fill, text-colour icon. Tooltip when closed. The chat's one is the sliders button that opens Chat settings.

### Step cells and the work line
- **Cell:** 7 × 16px, 1.5px radius, 2px apart, coloured by kind (see Colors). One per tool call.
- **Work line (done):** "Worked for 1m 45s", a chevron, the strip of cells, then "14 steps" in the terminal font at the right. 34px high, muted. Clicking it opens the step list.
- **Work line (running):** a text-colour spinner, the verb in text colour ("Reading", "Running", "Editing", "Thinking", "Writing"), the current label in a surface pill in the terminal font, the strip, and the running clock at the right. While Pi waits on a question the verb is "Waiting for your answer" and there is no spinner.
- **Work line (waiting):** when Pi's turn ended but subagents it started still run, the last turn's line keeps a text-colour spinner and says "Waiting for a subagent" ("Waiting for 2 subagents"), its clock running from the turn's start; the answer's footer waits too. The reply box stays usable: Pi itself is idle.
- **Overflow:** when the strip outgrows the column, the oldest cells give way to a muted "+N" count.
- **Hover:** a text-colour outline around the cell and a tooltip above it: "run ctest -R dmtx_proto · failed · 8s".
- **Motion:** a new cell grows from 2px to full height (160ms, ease-out); the running step's cell pulses its opacity (0.35 to 1, 1.2s).
- **Text only:** the "Tool activity: Text only" setting removes the strip; the words and counts stay.

### Step list
Opened under the work line between two rules, it opens and closes by height (180ms, ease-out). Each line is 24px in the terminal font 12px: a 7 × 14px cell, the verb in a 44px muted column, the label in text colour, the duration in muted (rose when failed). Pi's remarks between steps sit on the same 24px lines in muted interface font. A step with output highlights on hover and opens its result below: a well-black block, 8px radius, indented 24px, in the terminal font.

### User bubble
Surface grey, 14px radius, 10 × 14px padding, message type, right-aligned, at most 560px. A message that invoked a skill (`/skill:tdd …`) opens with a 22px raised tag (5px radius, book icon, the skill's name in the terminal font 12.5px), then what was typed after it; Pi's expansion of the skill is never shown. Copy gives the message as typed.

### Answer
Markdown in prose type, selectable. Line breaks are kept as Pi wrote them. Code blocks: well, 1px rule, 10px radius, 12 × 14px padding, terminal font on 20px lines, syntax coloured from the terminal's ANSI slots (see the Cells Carry the Colour Rule), scroll sideways rather than wrap; a 26px copy button (surface, rule border, muted icon) appears top-right on hover and shows a check for 1.5s after copying.

### Changed files
A rule-bordered card (10px radius): a 34px heading row ("2 changed files" at 500 with total counts), then one 34px row per file (file icon, path in the terminal font, counts), rows divided by rules. Counts are green +N and rose −N in the terminal font.

### Reply box
- **Style:** surface grey, 14px radius, a 1px rule tinted toward the accent, 15px text growing from one to eight lines, placeholder "Reply to Pi".
- **Under the text:** the model chip (text colour) and thinking chip (muted), each 24px, 7px radius; hover or open fills raised grey. They open a menu above (popover grey, rule border, 10px radius, 4px padding, 28px rows with a check on the current one).
- **Send / stop:** a 28px accent disc at the right with an up-arrow; idle (empty box) it is raised grey with a dim arrow. While Pi works it becomes a stop square. Hover fades it to 86%. Enter sends, Shift+Enter breaks a line, Esc stops.
- **Slash menu:** a `/` at the start of the box opens a list above it, filtered as you type: Pi's session commands (/new, /compact, /resume, /tree) first, then its skills, prompt templates and extension commands. Rows are 30px: the command in text colour, its description in muted 12.5px (truncates), its kind in muted 12px at the right; at most nine show, the rest scroll. The highlighted row is hover grey mixed 6% toward the text colour; ↑↓ move, Tab or Enter take it (a skill or command goes into the box, `/skill:tdd `; a session command runs or opens its picker), Esc closes it until the text changes. While Pi is not idle the session rows are dim and read "When Pi is idle". Typing `/compact focus on tests` and Enter compacts with those instructions.
- **Pickers (Resume, Tree):** the same popover over the box, at most 560px wide (popover grey, rule border, 10px radius, large shadow). A 40px search line (search icon, 13px field, rule below), then 30px rows: ↑↓ move, Enter or a click picks, Esc closes, typing filters (every word must match). "Asking Pi…" with a spinner until Pi's list arrives. Resume rows: a check on the current session, the title (text colour when highlighted or current), then the message count and age in the terminal font 12px at the right; it opens on the newest other session. Tree rows: your messages, indented 14px under each fork, each led by a 6px dot (text colour where you are, muted on the active branch, a dim ring elsewhere), its label as a raised tag, and "you are here" in muted; it opens where Pi is. Under the tree, a 36px row with a switch "Summarize the branch you leave" (off by default; a 26 × 16px track, raised off and accent on, its 12px knob sliding in 140ms) and a muted "Tab" that toggles it.

### Question card
Above the reply box when Pi asks: a 14px-radius card with an input-grey border and 14px padding. The question in question type, then options as rows of at least 36px (9px radius, rule border, surface on hover), each led by a 20px numbered tag in the terminal font: the label (14px) and its description under it (muted 13px). Nothing truncates: the question, labels and descriptions wrap, and the questions scroll past 440px. Number keys pick. A picked option (multi-select) takes an accent border and an accent tag with a check. Under them, a 36px surface field "Or write your own answer", and for multi-select an "Answer" button (accent when something is picked, raised and dim when not).

### Status bar
34px, the terminal font 12px, muted, rule above. Groups, separated by short rules: Context with 40 cells (6 × 13px; used in text colour, unused outlined) and "113k of 1M"; branch icon, repository and branch; cost; each usage limit as its label, 10 cells and a percentage, then "resets 2h 10m" ("5h ▮▮▮▮▯▯▯▯▯▯ 38%  resets 2h 10m", "Week …"); a figure without a limit is its label and value ("Prompt ~0.5cr"). Values are text colour at 500; words stay muted. When Pi's usage entries carry no figures, they are read from the footer's text.

### Chat settings
A 228px surface panel under the sliders button (12px radius, rule border, 14px padding, large shadow). Sections, each with a 12px muted label and, where useful, its value in the terminal font at the right (colours and fonts are Settings > Look's, not the chat's):
- **Tool activity:** Cells (default) | Text only.
- **Reading width:** Narrow 680 | Medium 760 (default) | Wide 900.

Choices are segmented: a card-ground 2px-padded track (8px radius) with 26px segments; the chosen one is surface with a rule border in text colour, the others muted.

### Ticket view (Tickets mod)
The picked ticket reads as a document. A header that does not scroll: the 28px id line (back arrow when narrow, `#id` in the terminal font, project / tracker as quiet text that opens their dropdown, then the watch, copy link and open-in-browser icon buttons; watching fills the eye surface), the title at 18px 600 (17 narrow), and the state row (the status as a 28px surface pill with a chevron, assignee and "updated 1d ago" in muted, and the ticket's main action as the 30px accent button: **Start work** ("Resume work" once worked on; its form opens under the row and the button steps down to plain while it is open), **Go to space** while the ticket's space has a Pi (selects it and focuses that Pi; no second Pi on the same session; a plain 30px **Other machine** before it opens the Start work form on a machine the ticket is not on, to move it), **Settle** once Resolved with something to settle). Under the state row, the **status line** (12.5px muted, from 680px of ticket width one line between 1 × 12px rules as the chat's status bar, narrower one part to a line): where it is live (machine in text colour, rom branch in the terminal font) and its PR ("PR rom #5985 open +1", opens it), no tests (they stay in Work); left out before any work. Below it, Description, Work (folded under a chevron heading until opened), Activity in a column; from 680px of ticket width the fields, Related, Watchers and Attachments sit in a 244px rail with its own scroll, rule-divided, under 12.5px muted headings. Narrower, the fields fold into one "Fields" line of their values and the other sections stack before Activity under the 13px 600 headings.
- **Fields:** 28px rows, the label muted 12.5px, the value as text (dates and numbers in the terminal font, "None" dim); pointed at, the row fills surface and a select shows its chevron. Empty ones fold into "N empty fields". % Done is ten status-bar cells and its figure.
- **Work:** labelled groups in the attachments' row style, no card: Machines, Pull requests, Tests (the regression suites: sanity runs and buildbot's), build.py runs (folded under a chevron until opened), Pi sessions (12.5px muted label with its count in the terminal font, 14px between groups; an empty group is left out, Machines says "Not worked on yet"). A row is 6px-inset, 6px radius, surface on hover when it does something: what it is on a line that wraps instead of truncating (a PR's title, a test's command in the terminal font), an end at the right (a test's result as a 14px icon with its word as tooltip: a rose cross for fail, with the failed count beside it in the terminal font for sanity; a accent check for pass; a muted stop for stopped, cancelled or no result; a muted spinner while it runs; "now" or the time span for a machine; "Reopen" for a session), then a 12px muted line of when · where · how long (a test that ran several times shows once, its latest, with "3 runs · 1 failed"), or a machine's branches, one per repo. Lists show the latest 5 until "Show all". Words: ticket, machine, space, clone, never "folder". Its heading holds a 26px **Settle** button until the ticket is Resolved (then Settle is the header's main action), or "Settled <date>" muted; unsaved work it waits for shows in rose under the state row with Cancel and an accent "Settle anyway".
- **Start work form:** a rule-bordered box under the state row: one Machine dropdown (the laptop first) whose rows carry the machine's state in dim 12px at the right ("free", "on this ticket", "on #31336" only for a clone that ticket claims, "free · cf6: 1 uncommitted" for an unclaimed clone not safe to reuse, "not answering"), env, branch, Pi; then one muted sentence of what it is for, not its steps ("Sets up uboard301 for work.", "Opens Pi on laptop.", "Makes a new clone on pevb12 (about 6 GB) and sets it up for work."; rose when refused, "Sure? " before it when asking), Cancel and the accent button. No unclaimed safe clone on the machine (a claimed one is never offered to another ticket): the button reads **New clone** and the note names `~/andromeda-<n>` and its cost (about 6 GB). On a machine other than the one(s) the ticket claims a clone on, a **✓ Free <machine>** toggle (on by default) makes it a move: the button reads **Move here** and the sentence ends ", moving the ticket from <machine>" (its space there closes, its clone is freed), and it is refused (rose, "Push first, or keep it on <machine>") while a ticket branch there has uncommitted or unpushed commits or a run of mine is going; off, the ticket stays on both.
- **Activity:** comments (22px initials tile, author at 500, time in the terminal font, a 22px surface "↩ name" tag for a reply whose quote was cut; pointed at, a 24px reply icon button at the right of its author line quotes it into the comment box as Redmine's Quote does, "Name wrote in #note-N:" and "> " lines, and scrolls to the box with the cursor after it) and one-line changes (a 6px dim dot) in time order; the last four comments and what follows them show, the rest folds into "N earlier updates". The comment box is the reply box.
- **Links:** a `#id` in the text, a related ticket or a subtask opens in the panel, not the browser; the back arrow (or Esc) returns along the trail, then to the list.
- **Adding:** a 24px + in a section's heading opens its form or menu; a row's remove × shows on hover and asks "Remove?" in rose before it acts. Watchers wear the 20px initials tile.

### Empty and error states
Centred in the conversation, at most 440px wide: a 15px title at 500, a 13px muted line, and when there is something to do, an accent button (30px, 8px radius, 13px at 500): "Open Terminal". Used for "Nothing here yet", "No chat for this Pi" (no extension or version mismatch) and "1-wsl is not answering". A silent machine also shows a rose notice above the reply box while the last conversation stays visible.

### What Pi loaded
An empty conversation shows, in the reading column from its top, Pi's logo on a 40px surface tile beside "Pi <version>" (15px at 500) over a 13px muted line, then labelled groups Context, Skills, Prompts, Extensions (12.5px muted label, its count in the terminal font). Rows are 30px, 6px-inset, 6px radius: a chevron, the name (skills in the UI font, paths and `/prompts` in the terminal font 12.5px), the description or path muted and truncated; rows that open fill surface on hover. Opened, the file hangs under its row behind a 2px rule-grey left line: its path in the terminal font 12px muted, front matter as a YAML code block, the rest as an answer's markdown. The session menu's "Version, skills, context…" (book glyph, open while Pi works) shows the same in place of the conversation, with a 28px back arrow beside the title; Esc or sending also returns. An older extension without the list keeps "Nothing here yet".

### Pi's version and update
The header shows Pi's version after "Pi" in the terminal font, 12px muted (in the chat it fills surface on hover and opens what Pi loaded). An out-of-date Pi adds a 24px chip after it, 7px radius, 12px at 500, amber text on amber at 15% (25% on hover) with a 12px glyph: "↑ Update to 1.8.0", then a surface chip with a spinner "Updating to 1.8.0…", then "⟳ Restart for 1.8.0" (dim while Pi works). What Pi loaded repeats it under its title, after an amber line ("Pi 1.8.0 is out.", "Pi 1.8.0 is installed. Restart Pi to use it.").

### Conversation motion
New rows fade in and rise 6px (160ms, ease-out); rows already there when the chat opens do not animate. Another session, or a move in its tree, starts the list over at its newest message with nothing open. While Pi compacts, the last row is a live line: a text-colour spinner and "Compacting…"; a command Pi refused shows as the rose notice above the reply box ("Pi's chat extension reports: …"). Spinners turn once per 900ms. The scroll thumb is a 4px rule-grey bar, 3px from the right edge.

## Do's and Don'ts

### Do:
- **Do** take every colour from the Herdr theme (`theme()`): surface, raised, border, input, muted, dim, accent and the ANSI slots. Derived colours (well, used cell, reply rule) are mixes of theme colours, not new hex values.
- **Do** give every tool call exactly one cell, coloured by its kind, and keep cells 2px apart.
- **Do** put figures in the terminal font and anything from a terminal (code, tool output) in the terminal font.
- **Do** keep the reading column at the chosen width (680, 760 or 900) with its 24px gutter.
- **Do** make an action discoverable by turning it text colour (or surface) on hover; keep it muted at rest.
- **Do** keep the Pi header identical in the chat and the terminal view, with the Chat | Terminal switch at its right.

### Don't:
- **Don't** use the accent for status, headings, rules or decoration; it marks what can be pressed or what is picked.
- **Don't** use blue or violet outside cells, amber outside a warning usage figure or an out-of-date Pi, or rose and green outside failures, warnings and line counts.
- **Don't** shadow anything that sits in the conversation; shadows are for things that float.
- **Don't** change the terminal's ANSI palette away from Tokyo Night; the cells depend on it.
- **Don't** let ligatures join typed signs, in the chat or the terminal.
- **Don't** drop figures or cells from the status bar when space is short; drop words first.

## Known drift

- **Cell size.** The direction contract says cells are one size everywhere. The code uses three: 7 × 16px in the work line, 7 × 14px in the opened step list, 6 × 13px in the status bar. This document records the code.
- **Colour outside cells.** The contract keeps data colours to cells. The code also uses rose for failure text, and removed-line counts, and green for added-line counts. Herdr's own sidebar (outside this config) shows coloured space avatars and green status dots in every screenshot.
- **Status colours.** `themes/leo.json` does not set `working`, `blocked` and `done`; under it they come from Herdr's defaults.
- **Screenshots predate the themes.** Everything in `.impeccable/review/` shows the black `leo` theme and Geist.
- **Screenshots predate the code.** The first review screenshots (`chat-*.png`, `terminal-view.png` in `.impeccable/review/`) predate the session menu, slash menu, pickers, syntax colours and the measured status bar; `slash-menu.png`, `session-menu.png`, `resume-picker.png`, `tree-picker.png`, `status-bar.png` and `code-syntax.png` show those. The pickers' and slash menu's text sizes were snapped to the type scale (12px, 13px) after their screenshots.
