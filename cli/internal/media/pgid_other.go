//go:build !unix

package media

import "os/exec"

func setpgid(*exec.Cmd) {}
