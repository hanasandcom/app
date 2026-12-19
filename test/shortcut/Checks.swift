import XCTest

@MainActor
final class Checks: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.hanasand.app")
    private var composer: XCUIElement {
        app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "What would you like to do?")).firstMatch
    }

    private func open() throws {
        continueAfterFailure = false
        app.terminate()
        app.launch()
        sleep(3)
        if !app.buttons["Close chat"].exists {
            let bubble = app.buttons["Reopen chat"]
            if bubble.exists { bubble.tap() }
            else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.49, dy: 0.12)).press(forDuration: 0.38) }
        }
        XCTAssertTrue(composer.waitForExistence(timeout: 6))
        XCTAssertFalse(app.buttons["Send prompt"].exists, "Refusing to submit an existing draft")
    }

    private func send(_ prompt: String, fresh: Bool = false) throws {
        try open()
        if fresh {
            let newChat = app.buttons["New chat"]
            XCTAssertTrue(newChat.isEnabled)
            newChat.tap()
            sleep(1)
        }
        composer.tap()
        usleep(300000)
        composer.typeText(prompt)
        usleep(350000)
        XCTAssertTrue(composer.value as? String == prompt, "Input mismatch. Nothing submitted.")
        let button = app.buttons["Send prompt"]
        XCTAssertTrue(button.isEnabled)
        button.tap()
    }

    private func route(_ prompt: String, _ expected: String) throws {
        try send(prompt)
        XCTAssertTrue(app.buttons["Close chat"].waitForNonExistence(timeout: 5))
        let target = app.descendants(matching: .any).matching(identifier: expected).firstMatch
        XCTAssertTrue(target.waitForExistence(timeout: 8), "Missing destination marker: " + expected)
        XCTAssertTrue(app.buttons["Reopen chat"].exists || app.buttons["Conversation history"].exists)
    }

    private func intel(_ prompt: String, _ query: String) throws {
        try route(prompt, "Threat search query")
        XCTAssertEqual(app.textFields["Threat search query"].value as? String, query)
        XCTAssertTrue(app.staticTexts[query].firstMatch.waitForExistence(timeout: 20))
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "Refresh result").firstMatch.waitForExistence(timeout: 5))
    }

    func test01() throws { try route("open the gallery", "Search images") }
    func test02() throws { try route("take me to the inbox", "Search mail") }
    func test03() throws { try route("go to virtual machines", "Search infrastructure") }
    func test04() throws { try route("open notes", "Open previous notes") }
    func test05() throws { try route("show me the menu", "Settings") }
    func test06() throws { try route("open watchlists", "Refresh watchlists") }
    func test07() throws { try route("go to organizations", "Create organization") }
    func test08() throws { try route("open automations", "Cron Jobs") }
    func test09() throws { try route("open scanner", "Scanner") }
    func test10() throws { try route("go to the AI page", "Conversation history") }
    func test11() throws { try route("go to intel", "Threat search query") }
    func test12() throws { try intel("search for APT29", "APT29") }
    func test13() throws { try intel("find CVE-2021-44228 in Intel", "CVE-2021-44228") }
    func test14() throws { try route("åpne bilder", "Search images") }
    func test15() throws { try route("gå til innboks", "Search mail") }
    func test16() throws { try route("vis notater", "Open previous notes") }
    func test17() throws { try route("go to hosts", "Search infrastructure") }
    func test18() throws { try route("open profile", "Profile") }
    func test19() throws { try route("open images", "Search images") }
    func test20() throws { try route("open mail", "Search mail") }
    func test21() throws { try route("go to infra", "Search infrastructure") }
    func test22() throws { try route("abre fotos", "Search images") }
    func test23() throws { try route("go to the chat tab", "Conversation history") }
    func test24() throws { try route("Can you open the email page?", "Search mail") }
    func test25() throws { try route("ir a infra", "Search infrastructure") }
    func test26() throws { try route("please open the notes tab", "Open previous notes") }
    func test27() throws { try route("go to the threat intelligence page", "Threat search query") }
    func test28() throws { try route("vis profil", "Profile") }
    func test29() throws { try route("gå til meny", "Settings") }
    func test30() throws { try route("åpne organisasjoner", "Create organization") }
    func test31() throws { try route("open vms", "Search infrastructure") }
    func test32() throws { try route("abre correo", "Search mail") }
    func test33() throws { try route("go to the scanner page", "Scanner") }
    func test34() throws { try route("show me the watchlists page", "Refresh watchlists") }
    func test35() throws { try route("åpne automatiseringer", "Cron Jobs") }
    func test36() throws { try route("open the photos tab", "Search images") }
    func test37() throws { try intel("look up APT42", "APT42") }
    func test38() throws { try intel("Slå opp APT28", "APT28") }
    func test39() throws { try intel("search intel for Cozy Bear", "Cozy Bear") }
    func test40() throws { try intel("find APT1 in Intel", "APT1") }
    func test41() throws { try intel("Can you look up APT29?", "APT29") }
    func test42() throws { try intel("find CVE-2024-3094", "CVE-2024-3094") }
    func test43() throws { try route("Can you please open the inbox?", "Search mail") }
    func test44() throws { try route("gå til galleri", "Search images") }
    func test45() throws { try route("take me to profile", "Profile") }
    func test46() throws { try route("show the virtual machines page", "Search infrastructure") }
    func test47() throws { try route("go to the chat", "Conversation history") }
    func test48() throws { try route("open the watchlists tab", "Refresh watchlists") }

    func test49() throws {
        try send(["show me the photoshoot mail", "open the mail about the photoshoot"].randomElement()!, fresh: true)
        let result = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Open email ")).firstMatch
        if result.waitForExistence(timeout: 15) { result.tap() }
        XCTAssertTrue(app.buttons["Archive"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Forward"].exists)
    }

    func test50() throws {
        try send(["which VMs do I have access to?", "hvilke vmer har jeg tilgang til"].randomElement()!, fresh: true)
        let search = app.textFields["Search infrastructure results"]
        XCTAssertTrue(search.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Open Infra"].exists)
    }
}
