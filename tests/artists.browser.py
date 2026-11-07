"""Run against a local server: python tests/artists.browser.py http://127.0.0.1:4173.

Requires the Python Playwright package and its Chromium browser.
An optional second argument saves desktop/mobile screenshots to that directory.
"""
import json
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright


def verify(page, url, screenshots=None):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    for pattern in ['https://fonts.googleapis.com/**', 'https://fonts.gstatic.com/**', 'https://i.ytimg.com/**']:
        page.route(pattern, lambda route: route.abort())
    page.goto(url, wait_until='domcontentloaded')
    page.locator('#player-artist').click()
    expect(page.locator('#artist-title')).to_have_text('Sora')
    assert page.locator('.artist-album').count() == 1
    assert page.locator('.artist-modal .track-row').count() == 2
    assert page.locator('.main-play').get_attribute('data-playing') == 'false'
    if screenshots:
        page.screenshot(path=str(screenshots / 'artist-desktop.png'), animations='disabled')
    page.locator('.artist-album > button').click()
    expect(page.locator('#artist-album-title')).to_have_text('Afterglow')
    assert page.locator('.artist-modal .track-row').count() == 2
    page.get_by_role('button', name='Back to artist').click()
    page.locator('.artist-play').click()
    expect(page.locator('.artist-play')).to_have_text('Pause')
    page.locator('.artist-modal .track-title').nth(1).click()
    expect(page.locator('#player-title')).to_have_text('First Light')
    page.locator('.artist-play').click()
    expect(page.locator('.artist-play')).to_have_text('Play')
    # Next wraps within this artist's queue, rather than continuing a mixed playlist.
    page.locator('.artist-modal .modal-close').click()
    page.locator('.player [data-action="next"]').click()
    expect(page.locator('#player-title')).to_have_text('Weightless')
    page.locator('.main-play').click()
    page.locator('#player-artist').click()
    page.set_viewport_size({'width': 320, 'height': 568})
    if screenshots:
        page.screenshot(path=str(screenshots / 'artist-mobile.png'), animations='disabled')
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth')
    assert page.locator('.artist-modal').evaluate('(el)=>el.scrollWidth <= el.clientWidth')
    page.locator('.artist-modal .track-title').last.scroll_into_view_if_needed()
    expect(page.locator('.artist-modal .track-title').last).to_be_in_viewport()
    # Keyboard focus stays inside the dialog and returns to its entry point.
    page.locator('.artist-modal button').last.focus()
    page.keyboard.press('Tab')
    expect(page.locator('.artist-modal .modal-close')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#player-artist')).to_be_focused()
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.locator('.album-name').first.click()
    page.locator('.modal-hero .artist-link').click()
    expect(page.locator('#artist-title')).to_have_text('Noa & The Waves')
    page.locator('.artist-back').click()
    expect(page.locator('#album-dialog-title')).to_have_text('Blue Hours')
    page.get_by_role('button', name='Close', exact=True).click()
    page.locator('.mini-art-button').click()
    page.locator('#full-artist').click()
    page.locator('.artist-back').click()
    expect(page.locator('.listening-room')).to_be_visible()
    page.keyboard.press('Escape')

    def api(route):
        data = route.request.post_data_json
        if data['query'] == 'Offline Artist':
            route.fulfill(status=503, content_type='application/json', body='{}')
            return
        items = [
            {'video_id': 'abcdefghijk', 'title': 'Remote song', 'artist': 'Remote Artist', 'duration_seconds': 200},
            {'video_id': '01234567890', 'title': 'Offline song', 'artist': 'Offline Artist', 'duration_seconds': 180},
        ] if data['page'] == 1 else [
            {'video_id': 'lmnopqrstuv', 'title': 'Second song', 'artist': 'Remote Artist - Topic', 'duration_seconds': 180},
            {'video_id': 'zyxwvutsrqp', 'title': 'Unrelated song', 'artist': 'Other Artist', 'duration_seconds': 180},
        ]
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'items': items, 'has_more': data['page'] == 1}))

    page.route('**/api/v1/search', api)
    page.locator('#quick-search-input').fill('Remote Artist')
    page.locator('#quick-search-input').press('Enter')
    page.locator('.quick-track-info .artist-link').first.click()
    expect(page.locator('#artist-title')).to_have_text('Remote Artist')
    expect(page.locator('.artist-modal .track-row')).to_have_count(1)
    assert page.locator('.artist-album').count() == 0
    page.locator('[data-action="artist-more"]').click()
    expect(page.locator('.artist-modal .track-row')).to_have_count(2)
    assert 'Unrelated song' not in page.locator('.artist-modal').inner_text()
    expect(page.locator('[data-action="artist-more"]')).to_be_hidden()
    page.get_by_role('button', name='Close', exact=True).click()
    page.locator('#quick-search-input').press('Enter')
    page.locator('.quick-track-info .artist-link').last.click()
    expect(page.locator('#artist-title')).to_have_text('Offline Artist')
    expect(page.locator('[data-action="artist-more"]')).to_have_text('Try again')
    expect(page.locator('.artist-modal .track-row')).to_have_count(1)
    page.locator('[data-action="artist-more"]').click()
    expect(page.locator('[data-action="artist-more"]')).to_have_text('Try again')
    assert not errors, errors


if __name__ == '__main__':
    screenshots = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    if screenshots:
        screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            verify(browser.new_page(viewport={'width': 1440, 'height': 900}), sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173', screenshots)
            print('PASS: artist/album navigation, playback, mobile, keyboard, search, pagination and retry; no JavaScript errors.')
        finally:
            browser.close()
