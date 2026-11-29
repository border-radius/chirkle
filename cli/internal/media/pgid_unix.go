//go:build unix

package media

import (
	"os/exec"
	"syscall"
)

func setpgid(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }
