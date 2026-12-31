# Calculator App

A small browser calculator with no package installation or build step. Open
`index.html` in a browser. The keypad supports addition, subtraction,
multiplication, division, decimals and remainder. For example, `9 % 4` gives
`1`; the `%` button does not calculate percentages.

| Keyboard | Action |
| --- | --- |
| Digits, decimal point and operators | Enter an expression (`×`, `÷` and `−` also work) |
| E | Enter a scientific exponent, e.g. `1e-3` |
| Enter or = | Calculate (Enter activates a focused button normally) |
| Backspace | Delete the previous character (or selected text in the display) |
| Delete | Delete the next character or selected text in the focused display |
| C or Escape | Clear |
| Ctrl/Cmd+Z | Undo a display edit |
| Ctrl+Y or Ctrl/Cmd+Shift+Z | Redo a display edit |

With the display focused, use arrow keys or select text to correct any part of an expression without clearing the whole draft. Keypad buttons still append at the end. Undo and redo are also available as buttons and apply only to the current display, never to saved calculations or memory. A new edit discards the redo branch.

Run the dependency-free tests with a recent Node.js version:

```sh
node --test calculator.test.cjs
```

Browser smoke check: enter `3 + 4 * 5` and expect `23`, then try `2 / 0` and
check that an error is announced while the original expression remains editable. Use Delete or append a missing operand to correct it, or Clear to start again.

Use parentheses on the keypad or keyboard to group operations (for example, `2*(3+4)`).

The eight most recent successful calculations stay in this browser. Pick an entry to reuse its expression choose **Copy history** to copy the most recent calculations as plain text, or choose **Clear history** to remove all saved entries. The app does not send this history anywhere.

Use M+ and M- to add or subtract the value of the displayed expression from memory. MR recalls that value; MC clears memory without changing the display. The memory line always shows the stored value while you enter or edit another expression. Memory is independent from calculation history and lasts only for the open page.
