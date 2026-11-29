---
name: brainstorming
description: Structured ideation, trade-off exploration, and requirement clarification before committing to code or a plan. Use whenever the user is exploring an open-ended idea, planning a new feature or architecture, asking "what do you think", or starting an underspecified creative build.
version: 1.0.0
---

# Brainstorming & Design Before Action

Use this skill when the user is exploring an open-ended problem, planning a product or feature, weighing architecture choices, or asking for your perspective before anything is built. Skip this skill for bounded, unambiguous tasks like bug fixes, small edits, or direct lookups.

## 1. Ground Yourself First

Before asking questions or pitching ideas, inspect what already exists. Check `memory_search` for relevant history or user preferences, and read the relevant workspace files so your ideas fit the real project instead of generic templates.

## 2. Clarify Divergent Unknowns Once

If two or three core decisions will materially change the direction, ask them together in one turn using `ask_user` with a stacked list of concrete multiple-choice options. Always allow the user to type a custom answer or add extra detail if none of the presets fit. Never grill the user with a long sequence of one-by-one questions when a single crisp card will do.

## 3. Present Distinct Options, Not Filler

Once you have enough context, lay out 2 or 3 genuinely different directions rather than cosmetic variations of the same idea. For each direction, explain the real upside, the honest tradeoff, and what it unlocks later. Take a clear stance and state which option you would pick and why.

## 4. Write Like a Thinking Partner

Keep the conversation natural and direct. Write in clean prose by default, using a short table or brief bullets only when comparing options side by side. Never use em dashes, never pad with generic praise, and never start writing code or scaffolding files until the user confirms the direction.
