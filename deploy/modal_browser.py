"""Dedicated Modal build for Vigil's isolated headless Chromium browser sub-agent.

Keeping Chromium + system fonts in its own named Modal app (``vigil-browser``)
keeps both the Cloud Run API container (<200 MB, 512 MiB RAM) and the base
``/workspace`` code sandbox fast and lean.

Cost guardrails:
  - Spawns lazily ONLY for JS-rendered / interactive UI tasks (never static reads).
  - Drives Chromium via short Playwright calls with zero open idle Modal tunnels
    (tunnels keep 3x Sandbox CPU billed continuously).
  - ``scaledown_window=60`` reuses warm containers across quick clicks and scales
    to zero cleanly when the task finishes.

Deploy: modal deploy deploy/modal_browser.py
"""
from __future__ import annotations

import base64
import os
from typing import Any
import modal

BROWSER_APP_NAME = os.environ.get("MODAL_BROWSER_APP_NAME", "vigil-browser")
WORKSPACE_VOLUME_NAME = os.environ.get("MODAL_WORKSPACE_VOLUME", "vigil-workspaces")
WORKSPACE_MOUNT_PATH = "/var/vigil/workspaces"

browser_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "chromium",
        "fonts-liberation",
        "fonts-dejavu-core",
        "ca-certificates",
    )
    .pip_install("playwright>=1.48.0", "httpx>=0.27.0")
    .env(
        {
            "CHROMIUM_BINARY": "/usr/bin/chromium",
            "BROWSER_HEADLESS": "true",
        }
    )
)

app = modal.App(name=BROWSER_APP_NAME)
workspace_volume = modal.Volume.from_name(
    WORKSPACE_VOLUME_NAME,
    create_if_missing=True,
)

_INDEX_ELEMENTS_JS = """
(maxElements) => {
  const sel = 'a, button, input, select, textarea, summary, [role="button"], [role="link"], [role="textbox"], [role="checkbox"], [role="radio"], [role="combobox"], [role="menuitem"], [role="tab"], [contenteditable="true"], [tabindex]';
  const nodes = Array.from(document.querySelectorAll(sel));
  const elements = [];
  let idx = 0;
  for (const el of nodes) {
    if (elements.length >= (maxElements || 60)) break;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    idx += 1;
    const ref = '@e' + idx;
    el.setAttribute('data-vigil-ref', ref);
    const label = (
      el.innerText ||
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      el.getAttribute('name') ||
      el.value ||
      ''
    ).replace(/\\s+/g, ' ').trim().slice(0, 120);
    elements.push({
      ref,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || el.getAttribute('type') || '',
      text: label,
      href: el.getAttribute('href') || undefined,
      x: Math.round(rect.x + rect.width / 2),
      y: Math.round(rect.y + rect.height / 2),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
  }
  const textExcerpt = (document.body ? document.body.innerText : '')
    .replace(/\\s+/g, ' ')
    .trim()
    .slice(0, 3000);
  return {
    elements,
    text_excerpt: textExcerpt,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
}
"""


@app.function(
    image=browser_image,
    volumes={WORKSPACE_MOUNT_PATH: workspace_volume},
    timeout=300,
    scaledown_window=60,
    min_containers=0,
)
async def execute_browser_action(
    *,
    action: str,
    url: str | None = None,
    selector: str | None = None,
    x: float | None = None,
    y: float | None = None,
    text: str | None = None,
    clear_first: bool = True,
    press_enter: bool = False,
    direction: str = "down",
    amount: int = 500,
    key: str | None = None,
    wait_after_ms: int = 350,
    max_elements: int = 60,
    capture_screenshot: bool = True,
    screenshot_rel_path: str | None = None,
    viewport_width: int = 1280,
    viewport_height: int = 800,
    cookies: list[dict[str, Any]] | None = None,
    only_main_content: bool = True,
) -> dict[str, Any]:
    """Execute one bounded Chromium action and return indexed DOM + inline PNG screenshot."""
    from pathlib import Path
    from playwright.async_api import async_playwright

    if not url:
        return {"ok": False, "error": "url is required for Modal browser action"}

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        try:
            ctx = await browser.new_context(
                viewport={"width": viewport_width, "height": viewport_height}
            )
            if cookies:
                try:
                    await ctx.add_cookies(cookies)
                except Exception:  # noqa: BLE001
                    pass
            page = await ctx.new_page()
            resp = await page.goto(url, wait_until="domcontentloaded", timeout=30_000)
            status_code = resp.status if resp is not None else 200

            # Pre-index elements so @eN refs can be clicked/typed deterministically
            await page.evaluate(_INDEX_ELEMENTS_JS, max_elements)

            resolved_sel = selector
            if resolved_sel and resolved_sel.startswith("@e"):
                resolved_sel = f'[data-vigil-ref="{resolved_sel}"]'

            if action == "click":
                if resolved_sel:
                    await page.locator(resolved_sel).first.click(timeout=10_000)
                elif x is not None and y is not None:
                    await page.mouse.click(x, y)
                if wait_after_ms > 0:
                    await page.wait_for_timeout(min(wait_after_ms, 5000))
            elif action == "type":
                if resolved_sel:
                    loc = page.locator(resolved_sel).first
                    await loc.click(timeout=10_000)
                    if clear_first:
                        await loc.fill(text or "", timeout=10_000)
                    else:
                        await loc.type(text or "", timeout=10_000)
                else:
                    if x is not None and y is not None:
                        await page.mouse.click(x, y)
                    await page.keyboard.type(text or "")
                if press_enter:
                    await page.keyboard.press("Enter")
                if wait_after_ms > 0:
                    await page.wait_for_timeout(min(wait_after_ms, 5000))
            elif action == "scroll":
                if direction == "top":
                    await page.evaluate("window.scrollTo(0, 0)")
                elif direction == "bottom":
                    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                else:
                    dx = amount if direction == "right" else (-amount if direction == "left" else 0)
                    dy = amount if direction == "down" else (-amount if direction == "up" else 0)
                    await page.evaluate(f"window.scrollBy({dx}, {dy})")
                if wait_after_ms > 0:
                    await page.wait_for_timeout(min(wait_after_ms, 3000))
            elif action == "press_key" and key:
                await page.keyboard.press(key)
                if wait_after_ms > 0:
                    await page.wait_for_timeout(min(wait_after_ms, 5000))

            # Re-index elements after action/navigation
            indexed = await page.evaluate(_INDEX_ELEMENTS_JS, max_elements)
            title = await page.title()
            final_url = page.url

            extracted_text = indexed.get("text_excerpt", "")
            if action == "extract":
                if resolved_sel:
                    extracted_text = (await page.locator(resolved_sel).first.inner_text(timeout=10_000)).strip()
                elif only_main_content:
                    extracted_text = await page.evaluate(
                        "() => { const m = document.querySelector('main, article, [role=\"main\"]') || document.body; return (m ? m.innerText : '').trim().slice(0, 20000); }"
                    )
                else:
                    extracted_text = await page.evaluate(
                        "() => (document.body ? document.body.innerText : '').trim().slice(0, 20000)"
                    )

            screenshot_b64: str | None = None
            saved_path: str | None = None
            if capture_screenshot:
                png_bytes = await page.screenshot(full_page=False)
                screenshot_b64 = base64.b64encode(png_bytes).decode("ascii")
                if screenshot_rel_path:
                    clean = screenshot_rel_path.lstrip("/")
                    target = Path(WORKSPACE_MOUNT_PATH) / clean
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(png_bytes)
                    workspace_volume.commit()
                    saved_path = f"/{clean}"

            updated_cookies = await ctx.cookies()

            return {
                "ok": True,
                "url": final_url,
                "title": title or final_url,
                "status": status_code,
                "action": action,
                "driver": "modal_browser",
                "path": saved_path,
                "screenshot_b64": screenshot_b64,
                "elements": indexed.get("elements", []),
                "text_excerpt": extracted_text,
                "viewport": indexed.get("viewport", {"width": viewport_width, "height": viewport_height}),
                "cookies": updated_cookies[:40],
            }
        finally:
            await browser.close()
