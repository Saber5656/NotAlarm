import XCTest

final class Check: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "app.alreadyup.prototype.preview")
  func target(_ name: String) -> XCUIElement {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "identifier == %@ OR label == %@", name, name)
    ).firstMatch
  }
  func shot(_ tag: String) {
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = tag
    shot.lifetime = .keepAlways
    add(shot)
  }
  func openComposer() {
    let add = app.buttons["アラームを追加"].firstMatch
    XCTAssertTrue(add.isEnabled && add.isHittable)
    shot("01-before-add")
    add.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    XCTAssertTrue(target("alarm-composer-sheet").waitForExistence(timeout: 10))
    Thread.sleep(forTimeInterval: 0.6)
  }

  func testAdd() {
    start()
    shot("01-home")
    openComposer()
    shot("02-time")
    XCTAssertTrue(target("閉じる").isHittable)
    XCTAssertTrue(target("この内容で追加").isHittable)
    let wheel = app.pickerWheels.firstMatch
    XCTAssertTrue(wheel.exists && wheel.isHittable, "wheel not usable")
    target("composer-tab-repeat").tap()
    Thread.sleep(forTimeInterval: 0.6)
    shot("03-repeat")
    ready(target("平日"))
    press("閉じる", swipe: false)
    XCTAssertTrue(target("alarm-composer-sheet").waitForNonExistence(timeout: 5))
  }
  // Keep vertical drags outside the picker so its wheel cannot change the time.
  func dragMargin(_ area: XCUIElement, from: CGFloat, to: CGFloat) {
    let start = area.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: from))
    start.press(
      forDuration: 0.1,
      thenDragTo: area.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: to)),
      withVelocity: .slow, thenHoldForDuration: 0.3)
  }

  func ready(_ item: XCUIElement, swipe: Bool = true) {
    let area = target("alarm-composer-scroll")
    for _ in 0..<3 {
      if item.exists && item.isHittable { return }
      if !swipe { break }
      if area.exists {
        dragMargin(area, from: 0.87, to: 0.42)
      } else {
        app.swipeUp()
      }
    }
    XCTAssertTrue(item.exists && item.isHittable, "control unreachable: \(item)")
  }
  func press(_ name: String, swipe: Bool = true) {
    let el = target(name)
    ready(el, swipe: swipe)
    el.press(forDuration: 0.15)
    Thread.sleep(forTimeInterval: 0.85)
  }
  func start() {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(ja)", "-AppleLocale", "ja_JP"]
    app.launch()
    XCTAssertTrue(app.buttons["アラームを追加"].waitForExistence(timeout: 30))
    Thread.sleep(forTimeInterval: 1.5)
  }
  func testFooter() {
    start()
    shot("01-home")
    let footer = target("bedside-guidance")
    XCTAssertTrue(footer.waitForExistence(timeout: 5))
    // At standard size the guidance is outside any scrollable content.
    let scroller = app.scrollViews.containing(.any, identifier: "bedside-guidance").firstMatch
    let viewport = scroller.exists ? scroller.frame : app.frame
    let bounds = viewport.insetBy(dx: -1, dy: -1)
    for _ in 0..<6 {
      if bounds.contains(footer.frame) && footer.isHittable { break }
      // A full flick can skip the first lines. Drag toward the center without inertia.
      let delta = (footer.frame.midY - viewport.midY) / app.frame.height
      let distance = min(0.50, max(0.10, abs(delta)))
      let startY: CGFloat = delta > 0 ? 0.78 : 0.22
      let endY = startY + (delta > 0 ? -distance : distance)
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.10, dy: startY)).press(
        forDuration: 0.1,
        thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.10, dy: endY)),
        withVelocity: .slow, thenHoldForDuration: 0.35)
    }
    shot("02-guidance")
    XCTAssertTrue(footer.isHittable)
    XCTAssertTrue(bounds.contains(footer.frame), "Guidance clipped: \(footer.frame) in \(viewport)")
    XCTAssertTrue(footer.label.contains("充電") && footer.label.contains("画面ロック"))
  }
  func choose(_ name: String, expected: String) {
    press(name)
    XCTAssertTrue(
      target("composer-summary").label.contains(expected),
      "Unexpected selection: \(target("composer-summary").label)")
  }
  // Requires a fresh, dedicated preview simulator. Creates and edits one alarm.
  func testFlow() {
    start()
    openComposer()
    let hourValue = Calendar.current.component(.hour, from: Date())
    let first = (8...11).contains(hourValue) ? 15 : 9
    let time = "\(first):37"
    let edited = "\(first+1):37"
    shot("02-time")
    XCTAssertTrue(target("閉じる").isHittable)
    XCTAssertTrue(target("この内容で追加").isHittable)
    let wheel = app.pickerWheels.element(boundBy: 0)
    XCTAssertTrue(wheel.waitForExistence(timeout: 8))
    wheel.adjust(toPickerWheelValue: "8")
    let summary = target("composer-summary")
    let changed = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "label CONTAINS '8:00'"), object: summary)
    wait(for: [changed], timeout: 5)
    shot("03-wheel")
    let enter = target("alarm-time-edit-trigger")
    ready(enter)
    if enter.frame.midY > target("alarm-composer-scroll").frame.maxY {
      dragMargin(target("alarm-composer-scroll"), from: 0.78, to: 0.32)
    }
    enter.press(forDuration: 0.15)
    Thread.sleep(forTimeInterval: 1)
    shot("04-input")
    let hour = target("alarm-hour-input")
    let minute = target("alarm-minute-input")
    XCTAssertTrue(hour.waitForExistence(timeout: 5))
    // Some iOS versions place the caret after the current value instead of selecting it.
    let clear = String(repeating: XCUIKeyboardKey.delete.rawValue, count: 2)
    let digits = String(format: "%02d", first)
    hour.typeText(clear + digits)
    Thread.sleep(forTimeInterval: 0.5)
    XCTAssertEqual(hour.value as? String, digits)
    minute.press(forDuration: 0.15)
    minute.typeText(clear + "37")
    XCTAssertTrue(app.keyboards.firstMatch.exists)
    shot("05-entered")
    press("この時刻に決定")
    for _ in 0..<3 {
      if target("composer-tab-repeat").isHittable { break }
      dragMargin(target("alarm-composer-scroll"), from: 0.18, to: 0.82)
    }
    press("composer-tab-repeat")
    choose("repeat-daily", expected: "毎日")
    choose("repeat-weekdays", expected: "平日")
    shot("06-weekdays")
    XCTAssertTrue(target("composer-summary").label.contains(time))
    let saturdayState = selectSaturday()
    shot("07-custom")
    XCTAssertTrue(
      target("composer-summary").label.contains("金・土"), target("composer-summary").label)
    press("この内容で追加", swipe: false)
    let os = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    if os.alerts.firstMatch.waitForExistence(timeout: 3) {
      XCTFail("Notification permission was not configured for this test simulator")
      return
    }
    XCTAssertTrue(target("alarm-composer-sheet").waitForNonExistence(timeout: 8))
    shot("08-saved")
    if target("お知らせを閉じる").isHittable { press("お知らせを閉じる") }
    reopen(time: time, repeatLabel: "金・土")
    shot("09-edit")
    let editWheel = app.pickerWheels.element(boundBy: 0)
    editWheel.adjust(toPickerWheelValue: String(first + 1))
    let changedTime = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "label CONTAINS %@", edited),
      object: target("composer-summary"))
    wait(for: [changedTime], timeout: 5)
    press("composer-tab-repeat")
    let saturday = target("土曜日")
    XCTAssertTrue(saturday.waitForExistence(timeout: 5))
    XCTAssertEqual(saturday.value as? String, saturdayState)
    choose("repeat-weekdays", expected: "平日")
    press("この内容で保存", swipe: false)
    XCTAssertTrue(target("alarm-composer-sheet").waitForNonExistence(timeout: 8))
    let rows = app.buttons.matching(NSPredicate(format: "label ENDSWITH 'のアラームを編集'"))
    XCTAssertEqual(rows.count, 1, "An edit must replace the original alarm")
    shot("10-edited")
    reopen(time: edited, repeatLabel: "平日")
    press("閉じる", swipe: false)
    XCTAssertTrue(target("alarm-composer-sheet").waitForNonExistence(timeout: 5))
  }

  func selectSaturday() -> String {
    press("repeat-custom")
    let saturday = target("土曜日")
    let scrollView = target("alarm-composer-scroll")
    // XCUI can mark a partly clipped row hittable even when its center is behind the footer.
    for _ in 0..<4 {
      let visible = scrollView.frame.insetBy(dx: 0, dy: 4)
      if saturday.exists && visible.contains(saturday.frame) { break }
      dragMargin(scrollView, from: 0.78, to: 0.32)
    }
    XCTAssertTrue(scrollView.frame.contains(saturday.frame))
    let previous = saturday.value as? String
    shot("07-before-saturday")
    saturday.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    Thread.sleep(forTimeInterval: 0.8)
    let selected = saturday.value as? String
    XCTAssertNotNil(selected)
    XCTAssertNotEqual(selected, previous)
    return selected ?? ""
  }

  func reopen(time: String, repeatLabel: String) {
    let button = app.buttons.matching(
      NSPredicate(
        format: "label CONTAINS %@ AND label CONTAINS %@ AND label CONTAINS 'アラームを編集'", time,
        repeatLabel)
    ).firstMatch
    for _ in 0..<7 {
      if button.exists && button.isHittable { break }
      app.swipeUp()
    }
    XCTAssertTrue(
      button.exists && button.isHittable, "Missing saved alarm for \(time) \(repeatLabel)")
    button.press(forDuration: 0.15)
    XCTAssertTrue(target("alarm-composer-sheet").waitForExistence(timeout: 5))
    Thread.sleep(forTimeInterval: 0.8)
    let saved = target("composer-summary").label
    XCTAssertTrue(saved.contains(repeatLabel) && saved.contains(time), saved)
  }
}
