"""Dedicated Modal build for Vigil's isolated headless Chromium browser sub-agent.

Keeping Chromium + system fonts in its own named Modal app (``vigil-browser``)
keeps both the Cloud Run API container (<200 MB, 512 MiB RAM) and the base
``/workspace`` code sandbox fast and lean.

Cost guardrails:
  - Spawns lazily ONLY for JS-rendered / interactive UI tasks (never static reads).
  - Drives Chromium via short ``sb.exec`` Playwright/CDP calls with zero open
    idle Modal tunnels (tunnels keep 3x Sandbox CPU billed continuously).
  - ``idle_timeout=60`` reuses warm sessions across quick clicks and scales to
    zero cleanly when the task finishes.

Deploy: modal deploy deploy/modal_browser.py
"""
from __future__ import annotations

import os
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
    text: str | None = None,
    screenshot_rel_path: str | None = None,
    viewport_width: int = 1280,
    viewport_height: int = 800,
) -> dict[str, object]:
    """Execute one bounded Chromium action and commit any PNG screenshot to Volume v2."""
    from pathlib import Path
    from playwright.async_api import async_playwright

    if action == "navigate" and not url:
        return {"ok": False, "error": "url is required for navigate"}

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        try:
            page = await browser.new_page(
                viewport={"width": viewport_width, "height": viewport_height}
            )
            if url:
                await page.goto(url, wait_until="domcontentloaded", timeout=30_000)
            if action == "click" and selector:
                await page.click(selector, timeout=10_000)
            elif action == "type" and selector and text is not None:
                await page.fill(selector, text, timeout=10_000)

            title = await page.title()
            final_url = page.url
            saved_path: str | None = None
            if screenshot_rel_path:
                clean = screenshot_rel_path.lstrip("/")
                target = Path(WORKSPACE_MOUNT_PATH) / clean
                target.parent.mkdir(parents=True, exist_ok=True)
                await page.screenshot(path=str(target), full_page=False)
                workspace_volume.commit()
                saved_path = f"/{clean}"

            return {
                "ok": True,
                "url": final_url,
                "title": title,
                "driver": "modal_browser",
                "path": saved_path,
            }
        finally:
            await browser.close()
