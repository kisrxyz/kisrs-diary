import XCTest

/// Дневник на iPhone в симуляторе: настоящий Safari, настоящие касания, экранная клавиатура.
/// Скриншоты — в папку из KD_OUT (run.sh передаёт её как TEST_RUNNER_KD_OUT). Записи — выдуманные (seed.html).
final class DiaryUITests: XCTestCase {
    var out = ""
    var n = 0
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        out = ProcessInfo.processInfo.environment["KD_OUT"] ?? NSTemporaryDirectory()
        app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        app.activate()
        sleep(2)
    }

    // MARK: помощники

    func shot(_ name: String) {
        n += 1
        let png = XCUIScreen.main.screenshot().pngRepresentation
        try? png.write(to: URL(fileURLWithPath: out + String(format: "%02d-", n) + name + ".png"))
    }

    func point(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate {
        XCUIApplication(bundleIdentifier: "com.apple.springboard").windows.firstMatch
            .coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
    }

    /// Палец ведёт по экрану от fromY к toY (доли высоты экрана).
    func drag(_ fromY: CGFloat, _ toY: CGFloat, _ v: XCUIGestureVelocity = .default) {
        point(0.5, fromY).press(forDuration: 0.05, thenDragTo: point(0.5, toY), withVelocity: v, thenHoldForDuration: 0)
    }

    /// Палец ведёт по экрану вбок от fromX к toX (доли ширины экрана).
    func hdrag(_ fromX: CGFloat, _ toX: CGFloat, _ y: CGFloat = 0.5) {
        point(fromX, y).press(forDuration: 0.05, thenDragTo: point(toX, y), withVelocity: .default, thenHoldForDuration: 0)
    }

    /// Вставить текст в поле из буфера, как человек: XCUITest не всегда печатает кириллицу.
    func paste(_ text: String, into el: XCUIElement) {
        UIPasteboard.general.string = text
        el.press(forDuration: 1.2); sleep(1)
        any("Вставить", "Paste").tap(); sleep(1)
    }

    func field() -> XCUIElement { app.textViews.firstMatch }
    /// Долгое нажатие на последнюю запись, где есть этот текст.
    func pressEntry(_ text: String) {
        let all = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text))
        let el = all.count > 0 ? all.element(boundBy: all.count - 1) : app.webViews.staticTexts.firstMatch
        el.press(forDuration: 0.9)
    }
    func pageButton(_ label: String) -> XCUIElement { app.webViews.buttons[label].firstMatch }
    /// В поле пароля Safari целиком строка не доходит (остаётся первый знак) — печатаем по знаку.
    func slowType(_ el: XCUIElement, _ text: String) {
        for ch in text { el.typeText(String(ch)); usleep(120_000) }
    }

    // MARK: проверки

    /// Прокрутка ленты, клавиатура, отправка, прокрутка с открытой клавиатурой, нажатие на ленту.
    func testScroll() {
        shot("start")
        drag(0.35, 0.75, .fast); shot("fling-moving")
        sleep(2); shot("fling-stopped")
        drag(0.75, 0.25, .fast); drag(0.75, 0.25, .fast); drag(0.75, 0.25, .fast); sleep(2); shot("bottom")
        field().tap(); sleep(2); shot("keyboard")
        field().typeText("Line one\nLine two")
        sleep(1); shot("typed")
        pageButton("Готово").tap(); sleep(1); shot("sent")
        drag(0.3, 0.55, XCUIGestureVelocity(400)); sleep(1); shot("keyboard-scroll")
        point(0.5, 0.25).tap(); sleep(2); shot("tap-feed-hides-keyboard")
    }

    /// Меню записи без клавиатуры и с ней, «Изменить», «Отменить», «Ещё».
    func testMenu() {
        point(0.3, 0.70).press(forDuration: 0.9); sleep(1); shot("menu")
        pageButton("Изменить").tap(); sleep(2); shot("edit")
        pageButton("Отменить").tap(); sleep(1); shot("cancelled")
        pressEntry("Line"); sleep(1); shot("menu-with-keyboard")
        pageButton("Копировать").tap(); sleep(1); shot("copied")
        point(0.92, 0.1).tap(); sleep(1); shot("more")
    }

    /// Режим страниц: листать свайпом и касанием края, оглавление, поиск, ручка, «Изменить» и обратно в ленту.
    func testPages() {
        pageButton("Листать страницы").tap(); sleep(2); shot("pages-last")
        hdrag(0.15, 0.85); sleep(1); shot("swipe-back")
        hdrag(0.15, 0.85); sleep(1); shot("swipe-back-2")
        hdrag(0.6, 0.5); sleep(1); shot("short-drag-stays")
        point(0.93, 0.5).tap(); sleep(1); shot("tap-right-edge")
        point(0.07, 0.5).tap(); sleep(1); shot("tap-left-edge")
        drag(0.75, 0.3); sleep(1); shot("vertical-drag-nothing")
        any("Оглавление").tap(); sleep(1); shot("toc")
        app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Ноябрь'")).firstMatch.tap(); sleep(1); shot("toc-november")
        any("Поиск").tap(); sleep(2); shot("search-keyboard")
        paste("лампу", into: app.webViews.searchFields.firstMatch); sleep(1); shot("search-results")
        app.webViews.buttons.matching(NSPredicate(format: "label CONTAINS 'лампу'")).element(boundBy: 2).tap(); sleep(2); shot("search-reveal")
        pageButton("Написать").tap(); sleep(2); shot("pen-keyboard")
        field().typeText("Page note"); sleep(1); shot("pen-typed")
        pageButton("Готово").tap(); sleep(2); shot("pen-sent-back-to-pages")
        pressEntry("Page note"); sleep(1); shot("menu-in-pages")
        pageButton("Изменить").tap(); sleep(2); shot("edit-from-pages")
        pageButton("Отменить").tap(); sleep(2); shot("edit-cancelled")
        pageButton("Читать лентой").tap(); sleep(2); shot("back-to-feed")
    }

    /// Кнопка страницы по началу подписи; если Safari показывает её не кнопкой (заголовок с кнопкой) — любой элемент.
    func webButton(_ prefix: String) -> XCUIElement {
        let p = NSPredicate(format: "label BEGINSWITH %@", prefix)
        let b = app.webViews.buttons.matching(p).firstMatch
        return b.exists ? b : app.webViews.descendants(matching: .any).matching(p).firstMatch
    }

    /// «Мысли»: переключить книгу, мысль с «откуда» на экранной клавиатуре, страница мысли и заметка, меню заметки
    /// и «Вернуть», назад к списку, список страницами, корзина.
    func testThoughts() {
        _ = pageButton("Поиск").waitForExistence(timeout: 15)
        shot("start")
        webButton("Дневник").tap(); sleep(1); shot("book-menu")
        webButton("Мысли").tap(); sleep(2); shot("thoughts")
        field().tap(); sleep(2); shot("thought-keyboard-source")
        field().typeText("A new thought"); sleep(1); shot("thought-typed")
        let src = app.webViews.textFields["Откуда"]
        src.tap(); sleep(1); shot("source-focused")
        src.typeText("a friend"); sleep(1); shot("source-typed")
        pageButton("Готово").tap(); sleep(2); shot("thought-sent")
        // Касание списка при открытой клавиатуре только прячет её, второе — открывает мысль.
        point(0.5, 0.3).tap(); sleep(1); shot("keyboard-hidden")
        drag(0.3, 0.6); sleep(1)
        app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Делай медленно'")).firstMatch.tap(); sleep(2); shot("thought-page")
        field().tap(); sleep(2); shot("note-keyboard")
        field().typeText("Note one"); sleep(1)
        pageButton("Готово").tap(); sleep(2); shot("note-sent")
        pressEntry("Note one"); sleep(1); shot("note-menu")
        pageButton("Удалить").tap(); sleep(1); shot("note-deleted")
        pageButton("Вернуть").tap(); sleep(2); shot("note-restored")
        point(0.5, 0.3).tap(); sleep(1)
        webButton("Мысли").tap(); sleep(2); shot("back-to-list")
        pageButton("Листать страницы").tap(); sleep(2); shot("thoughts-pages")
        hdrag(0.15, 0.85); sleep(1); shot("thoughts-pages-back")
        point(0.5, 0.45).tap(); sleep(2); shot("tap-card-in-pages")
        if webButton("Мысли").exists && !pageButton("Листать страницы").exists { webButton("Мысли").tap(); sleep(2) }
        shot("back-to-pages")
        pageButton("Читать лентой").tap(); sleep(1)
        point(0.92, 0.1).tap(); sleep(1); shot("more")
        webButton("Открыть корзину").tap(); sleep(2); shot("trash")
        webButton("Вернуть").tap(); sleep(1); shot("trash-restored")
    }

    /// Синхронизация с поддельным GitHub (run.sh sync): «Ещё» → «Настроить» → ключ → пароль.
    /// В поля пароля симулятор не пропускает набор от XCUITest (даже на пустой странице), поэтому как человек:
    /// ключ вставляем из буфера, пароль берём тот, что предлагает Safari («Сохранить и заполнить»).
    func testSync() {
        point(0.92, 0.1).tap(); sleep(1); shot("more")
        pageButton("Настроить").tap(); sleep(1); shot("panel")
        let repo = app.webViews.textFields.element(boundBy: 1)
        repo.tap(); sleep(2)
        // После перезагрузки симулятора клавиатура один раз показывает подсказку про набор скольжением
        let tip = any("Продолжить", "Continue")
        if tip.exists { tip.tap(); sleep(1) }
        shot("repo-keyboard")
        repo.typeText("kisrs-diary-data"); sleep(1); shot("repo-typed")
        UIPasteboard.general.string = "test-token"
        let token = app.webViews.textFields.firstMatch
        token.tap(); sleep(1)
        token.press(forDuration: 1.2); sleep(1); shot("token-menu")
        any("Вставить", "Paste").tap(); sleep(1); shot("token-pasted")
        pageButton("Дальше").tap(); sleep(3); shot("password-step")
        app.webViews.secureTextFields.element(boundBy: 0).tap(); sleep(2); shot("password-suggest")
        // Окно Safari «Использовать надежный пароль?» — чужой процесс, кнопку видно только на экране
        point(0.5, 0.936).tap(); sleep(2); shot("password-filled")
        pageButton("Подключить").tap(); sleep(10); shot("connected")
        point(0.92, 0.1).tap(); sleep(1); shot("more-on")
        point(0.5, 0.15).tap(); sleep(1)
        field().tap(); sleep(2); shot("composer-keyboard")
    }

    /// «В этот день» и книга в PDF (run.sh book): карточка над полем ввода, нажатие открывает ту запись; в страницах
    /// карточки нет, а ручка показывает её над полем; «Скрыть до завтра»; «Ещё» → «Собрать PDF» → «Сохранить PDF»
    /// открывает «Поделиться» с файлом → «Сохранить в Файлы».
    func testBook() {
        _ = pageButton("Поиск").waitForExistence(timeout: 15)
        shot("start-memories")
        webButton("Год назад").tap(); sleep(2); shot("memory-revealed")
        drag(0.75, 0.25, .fast); drag(0.75, 0.25, .fast); drag(0.75, 0.25, .fast); sleep(2); shot("back-to-bottom")
        pageButton("Листать страницы").tap(); sleep(2); shot("pages-last-entry")
        pageButton("Написать").tap(); sleep(2); shot("pen-card-above-composer")
        point(0.5, 0.3).tap(); sleep(1)
        pageButton("Листать страницы").tap(); sleep(2)
        pageButton("Читать лентой").tap(); sleep(2)
        pageButton("Скрыть до завтра").tap(); sleep(1); shot("memories-hidden")
        point(0.92, 0.1).tap(); sleep(1); shot("more")
        drag(0.85, 0.35); sleep(1); shot("more-scrolled")
        pageButton("Собрать PDF").tap(); sleep(1); shot("pdf-working")
        let save = pageButton("Сохранить PDF")
        _ = save.waitForExistence(timeout: 60); sleep(1); shot("pdf-ready")
        save.tap(); sleep(3); shot("share-sheet")
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Файл' OR label CONTAINS 'Save to Files'")).firstMatch.tap()
        sleep(3); shot("save-to-files")
        any("Сохранить", "Save").tap(); sleep(2); shot("saved")
    }

    func any(_ labels: String...) -> XCUIElement {
        let p = NSPredicate(format: "label IN %@", labels)
        return app.descendants(matching: .any).matching(p).firstMatch
    }

    /// Версия «на экране Домой»: добавить из Safari, если её ещё нет, открыть и проверить то же самое.
    func testHome() {
        let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let name = "Kisr’s Diary"
        sb.activate(); sleep(1)
        if !sb.icons[name].exists {
            app.activate(); sleep(1); shot("safari")
            app.buttons["MoreMenuButton"].tap(); sleep(2); shot("safari-menu")
            app.buttons["ShareButton"].tap(); sleep(3)
            app.swipeUp(); sleep(1); shot("share")
            app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Домой' OR label CONTAINS 'Home Screen'")).firstMatch.tap()
            sleep(2)
            shot("add")
            app.buttons.matching(NSPredicate(format: "label == 'Добавить' OR label == 'Add'")).firstMatch.tap()
            sleep(3)
        }
        sb.activate(); sleep(1)
        shot("home-screen")
        sb.icons[name].tap(); sleep(6)
        app = XCUIApplication(bundleIdentifier: "com.apple.webapp")
        shot("start")
        drag(0.35, 0.75, .fast); sleep(2); shot("scrolled")
        drag(0.75, 0.25, .fast); drag(0.75, 0.25, .fast); sleep(2)
        field().tap(); sleep(2); shot("keyboard")
        field().typeText("Line one")
        pageButton("Готово").tap(); sleep(1); shot("sent")
        pressEntry("Line"); sleep(1); shot("menu-with-keyboard")
    }
}
