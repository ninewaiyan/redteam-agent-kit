---
name: wsl-kali
description: Use when running security tools in a WSL Kali Linux environment. When OpenCode runs natively inside WSL Kali, execute all shell commands directly in bash (no `wsl -d` wrapper, no Windows CMD/PowerShell). On other OSes, use native bash/PowerShell equivalents.
---

# WSL Kali Linux Skill

**If OpenCode is running inside WSL Kali Linux, you are already in Kali.** Every bash command, file operation, and tool execution runs directly in this environment. There is no Windows host layer and no `wsl -d kali-linux` wrapper needed.

## Core Rule

- **Run commands directly in bash.** Do NOT prefix commands with `wsl -d kali-linux --`.
- Do NOT use PowerShell / CMD cmdlets (`Get-ChildItem`, `Test-Path`, `curl.exe`, `Invoke-WebRequest`) inside Kali.
- Use standard Unix/Linux commands (`ls`, `test -f`, `curl`, `grep`, `find`, ...).
- If OpenCode is running on Windows and security tools live in WSL, prefix with `wsl -d <distro> -- bash -c '...'` only in that case.

## Command Execution Pattern

```bash
# Check system info
uname -a && cat /etc/os-release | grep -i kali

# List files
ls -la ~

# Install system packages (needs sudo)
sudo apt update && sudo apt install -y PACKAGE_NAME

# Userspace tools (no sudo)
python3 -m pip install --user PACKAGE_NAME

# Go tools (Go >= 1.21)
GOBIN="$HOME/.local/bin" go install <module>@latest

# Run security tools
nuclei -version
subfinder -version
```

## Toolchain Locations (typical userspace install)

| What | Path |
|---|---|
| User binaries (Go, python scripts, symlinks) | `~/.local/bin` |
| Go binaries | `~/go/bin` or `~/.local/bin` |
| SecLists wordlists | `~/.local/share/seclists` |
| OpenCode project config | `<project>/.opencode/` |
| OpenCode global config | `~/.config/opencode/` |
| Windows files (from WSL) | `/mnt/c/...` |
| Engagement workspaces | `./engagements/` (relative to workspace) |

Make sure tools are on `PATH`:

```bash
export PATH="$HOME/.local/bin:$HOME/go/bin:$PATH"
```

## Path Conversions (if a skill mentions Windows paths)

| Windows | WSL Kali |
|---|---|
| `C:\Users\<User>\Desktop` | `/mnt/c/Users/<User>/Desktop` |
| `C:\Users\<User>\Documents` | `/mnt/c/Users/<User>/Documents` |
| `D:\Projects` | `/mnt/d/Projects` |
| `C:\Users\<User>` | `/mnt/c/Users/<User>` |

## MCP Security Tools

The `wsl-security-tools` MCP server exposes these tools when installed (they execute directly in the POSIX environment):

- Recon: `nuclei-scan`, `subfinder`, `httpx`, `katana`, `ffuf`, `whatweb`
- Exploit: `sqlmap`, `nmap`, `bloodhound`, `crackmapexec`, `evil-winrm`
- Utility: `chisel`, `security-tools-check`

Use the MCP tools when available; otherwise run the underlying binaries directly.

## Environment Verification

```bash
# Confirm Kali (in WSL)
cat /etc/os-release | grep -i kali

# Confirm user
whoami

# List security tool locations
for t in nuclei subfinder httpx katana ffuf sqlmap nmap whatweb chisel \
         bloodhound-python nxc crackmapexec evil-winrm dnsx naabu; do
  printf "%-18s %s\n" "$t" "$(command -v "$t" || echo MISSING)"
done
```

## Error Handling

1. Check tool exists: `command -v tool-name`
2. Check PATH: `echo $PATH`
3. Install missing Go tool: `GOBIN="$HOME/.local/bin" go install <module>@latest`
4. Install missing Python tool: `python3 -m pip install --user PACKAGE`
5. Install missing APT tool (needs sudo password): `sudo apt install -y PACKAGE`

## Special Cases

- Interactive commands: run directly in the shell.
- Long-running commands: `timeout 300 your-command` or background with `nohup ... &`.
- Multi-line scripts: use `bash -c '...'` or a heredoc.

## When to Use This Skill

- Installing packages or tools
- Running security tools (nuclei, subfinder, httpx, katana, ffuf, sqlmap, nmap, ...)
- Python/pip operations
- Go tool installations
- File operations and system administration

**Never use Windows CMD/PowerShell inside Kali. Always use native Linux commands via bash.**
