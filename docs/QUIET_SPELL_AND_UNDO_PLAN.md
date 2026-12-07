# Plan: quiet spells, and "undo that" by voice

Status: quiet spells released in v0.4.30 (2026-12-07); undo and follow-ups built 2026-12-07, not released.

## 1. Quiet spells: a check during the day, not just the morning

### What exists

A daily check-in (`family/checkin.ts`) looks for a sign of someone between two times each morning (05:00 to
11:00 by default): a light switched by a person, motion, an understood voice command, water running, or the
app used by the people chosen. With none by the end, it can ask at home first ("…你冇事吖嘛？") and then tells
the family.

### What's missing

After the morning, nothing watches. A fall at 2 PM isn't noticed until the next morning's check-in, up to 20
hours later.

### Proposal

Add a **quiet spell** to each check-in: "and tell us if it's quiet for more than **N hours** between **A** and
**B**". For example, 4 hours between 08:00 and 21:00.

- **The same signs as the check-in**, read the same way: switches by a person, motion (Ring cameras left out by
  default), understood voice commands, water running, the chosen people's app use. No new hardware.
- **Ask first, as the check-in does:** a speaker asks in the person's language and listens. "I'm OK" ends it;
  "I'm not OK", or no answer twice 5 minutes apart, tells the family. Any sign meanwhile ends it too.
- **Once per quiet spell:** after an alert, it waits for a sign before it can alert again, so a long nap or
  an afternoon out doesn't send alert after alert.
- **Away:** nothing while Away mode is on, or on a day the check-in is paused.
- **Not on a backup HomeHub**, as for check-ins.
- **Settings (each check-in, admin only):**
  - **Quiet spell:** Off / 3 hours / 4 hours / 6 hours. Off for existing check-ins; 4 hours is preselected
    when it's turned on.
  - **Between:** a start and end time (time pickers), 08:00 and 21:00 to start with. The end must be after the
    start; a spell that runs past the end isn't reported (the next morning's check-in takes over).
  - Changes apply at once, with no restart. A spell already being counted keeps counting from the last sign.

### Choices made

1. **How long counts as quiet:** set in Settings (3, 4 or 6 hours), 4 suggested. Shorter catches trouble
   sooner but fires during naps.
2. **Which hours:** set in Settings, 08:00 to 21:00 suggested.
3. **A TV being on is not a sign** (decided 2026-12-07): it's often on with nobody watching.

### Risks

- **False alarms on quiet days** (reading, napping). Asking first keeps most of them at home.
- **Signs it can't see:** someone sitting still in a room with no sensor. Motion sensors in the main rooms help;
  the plan can say which rooms have none.

## 2. "Undo that" and follow-ups by voice

### What exists

Follow-ups work for questions (`nlp/question-reader.ts`: "what should I wear?" after asking the weather), but
not for commands. Nothing undoes a command.

### Proposal

**Undo:** within 2 minutes of a command, at the same speaker (or the same Chat), "undo that", "put it back",
"唔係呀，返返轉頭", "不对，恢复", "không phải, trả lại" puts every device the command switched back the way it
was: on stays on, off goes back off. Said back: "Put back Kitchen ceiling lights."

- Only what that command switched, and only if nothing else has switched them since.
- Not scenes that armed the alarm, and never a garage door opened (none are opened by voice).
- A misheard command becomes cheap to fix: one sentence, not a second full command.

**Follow-ups:** within 2 minutes, a short command that leans on the last one:
- "and the counter lights too", "開埋客廳", "cả đèn phòng khách nữa": the same on or off, for another device.
- "for 20 minutes", "半個鐘", "ba mươi phút": a timer on what was just switched.
- "not that one, the porch light": undo, then the same command for the light named.

Each is said in the language asked, from the message catalog.

### Choices to make

1. **How long undo stays possible:** suggest 2 minutes.
2. **Undo from any speaker, or only the one that heard it:** suggest the same speaker, or Chat for the same
   person, so two rooms don't undo each other.

### Risks

- **"Undo" heard by mistake** (TV): it only puts back the last voice command's devices, within 2 minutes, so the
  harm is small and visible. It's said back.
- **Follow-ups read as new commands:** "and the counter lights" alone with no recent command is a miss, as now.

## Order

Quiet spells first (safety), then undo and follow-ups. Each is checked against the replay of real commands
before release (`CLAUDE.md`).
