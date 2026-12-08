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
