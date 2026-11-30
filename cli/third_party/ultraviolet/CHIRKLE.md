# Patched ultraviolet

A copy of `github.com/charmbracelet/ultraviolet` at `v0.0.0-20261008173134-6b8d4baf91b4` (the version Bubble Tea
v2.2.0 requires), used through the `replace` in `cli/go.mod`. One change, in `terminal_renderer.go`:

- `paintLine` returns early when the row is the same as what is on screen and nothing disturbed it this render
  (`rowsEqual`, added at the end of the file). Without it, every row with a wide character (emoji, CJK, `＃`) is
  erased from column 0 and written again on every frame, because Bubble Tea touches every row each frame and a
  drift-prone row is always repainted, not diffed. That erase wipes the Sixel and iTerm2 pictures beside the row, so
  they blink each time anything changes, such as a key typed in the composer.

`TestPreviewsInATerminal` (cli/internal/ui/e2e_test.go) checks that typing paints no picture again. Drop this copy
and the `replace` once upstream skips unchanged rows; that test says whether it does.
