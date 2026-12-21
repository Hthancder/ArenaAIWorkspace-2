"""Drive the visible playlist selector, including historical --before compares."""
async def choose_shelf_layout(page, name):
    opener=page.get_by_test_id('playlist-view-launcher')
    if await opener.count():
        await opener.click()
        await page.get_by_test_id('playlist-view-options').get_by_role('button', name='Bố cục: '+name, exact=True).click()
    else:
        await page.get_by_label('Xem dạng '+name, exact=True).click()
