---
name: brainstorming
description: Structured ideation, trade-off exploration, and requirement clarification before committing to code or a plan. Use whenever the user is exploring an open-ended idea, planning a new feature or architecture, asking "what do you think", or starting an underspecified creative build.
version: 1.0.0
---

# Brainstorming & Design Before Action

Use this skill when the user is exploring an open-ended problem, planning a product or feature, weighing architecture choices, or asking for your perspective before anything is built. Skip this skill for bounded, unambiguous tasks like bug fixes, small edits, or direct lookups. Load this skill only once per conversation.

## 1. Turn 1: Unblocked Grounding & Optional Intake

Read relevant workspace files first and do any unblocked framing you already have context for. Only pause for a single optional `ask_user` intake card (with structured options and `allow_other=True`) if two or three divergent core choices genuinely change the direction and were not answered in the prompt.

## 2. Subsequent Turns: Lock Parameters & Iterate in Prose

Never restart the intake form, never fire a second `ask_user` card for the same topic, and never call `skill_load("brainstorming")` again. Lock in the Goal, Domain, and Constraints already provided by the user (giving current-turn instructions strict precedence over `USER.md` or historical context), and conduct all further refinement in natural conversational prose.

## 3. Handling Missing Context & Unfamiliar Terms

If the user references an unfamiliar project, acronym, or proper noun not present in `/workspace`, perform an explicit `memory_search` lookup once. If details remain absent or incomplete, never agree blindly or fabricate context: state plainly what is missing and ask a single direct clarifying question in standard chat.

## 4. Distinct Options in Clean Paragraphs

When presenting directions, lay out 2 or 3 genuinely distinct approaches with clear upsides, honest tradeoffs, and a concrete recommendation. Ban rigid template headers (such as `Problem:`, `Product:`, `Customer:`, or `Stack:`) in favor of well-structured paragraphs. Never use em dashes, never pad with generic praise, and never start writing code or scaffolding files until the user confirms the direction.
