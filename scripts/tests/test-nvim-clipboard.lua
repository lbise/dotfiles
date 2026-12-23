-- Run from the repository root:
-- nvim --clean --headless -l scripts/tests/test-nvim-clipboard.lua
package.path = "dot/.config/nvim/lua/?.lua;" .. package.path

local function setup(env, provider)
	for _, name in ipairs({ "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "HC_TERMINAL_ID", "WAYLAND_DISPLAY", "WAYLAND_SOCKET", "DISPLAY", "REX_BLOCK", "TMUX" }) do
		vim.env[name] = env[name]
	end
	vim.g.clipboard = provider
	package.loaded["core.clipboard"] = nil
	require("core.clipboard").setup()
end

-- Local, not WSL: keep Neovim's detection (wl-copy on the Arch desktop).
if vim.fn.has("wsl") == 0 then
	setup({}, nil)
	assert(vim.g.clipboard == nil, "Keep automatic detection for local sessions")
end

-- Herdr terminal: remote machines have no SSH_* and no Wayland.
setup({ HC_TERMINAL_ID = "t1" }, nil)
if vim.fn.has("wsl") == 0 then
	assert(type(vim.g.clipboard) == "table" and vim.g.clipboard.name == "osc52", "Use OSC 52 in remote Herdr terminals")
	setup({ HC_TERMINAL_ID = "t1", WAYLAND_DISPLAY = "wayland-1" }, nil)
	assert(vim.g.clipboard == nil, "Keep automatic detection in local Herdr terminals")
else
	assert(vim.g.clipboard ~= nil and vim.g.clipboard.name ~= "osc52", "Keep the WSL provider in Herdr")
end

-- tmux already chose its provider.
setup({ SSH_CONNECTION = "1 2 3 4", REX_BLOCK = "b1" }, "tmux")
assert(vim.g.clipboard == "tmux", "Keep the tmux provider")

local function check_yank(env)
	setup(env, nil)
	assert(type(vim.g.clipboard) == "table" and vim.g.clipboard.name == "osc52", "Use OSC 52 for " .. vim.inspect(env))
	if env.SSH_CONNECTION and vim.g.loaded_clipboard_provider then
		-- The previous yank loaded Rex's provider in this process.
		vim.g.loaded_clipboard_provider = nil
		vim.cmd.runtime("autoload/provider/clipboard.vim")
	end
	vim.o.clipboard = "unnamedplus"
	local output = {}
	vim.api.nvim_ui_send = function(data)
		output[#output + 1] = data
	end
	vim.api.nvim_buf_set_lines(0, 0, -1, false, { "clipboard-test" })
	vim.cmd("normal! gg0yy")
	local expected = "\027]52;c;" .. vim.base64.encode("clipboard-test\n") .. "\027\\"
	assert(table.concat(output):find(expected, 1, true), "Unexpected clipboard output: " .. vim.inspect(output))
	if env.REX_BLOCK then
		vim.cmd("normal! p")
		assert(vim.api.nvim_buf_line_count(0) == 2 and vim.api.nvim_get_current_line() == "clipboard-test", "Paste last Rex yank")
	end
end

if vim.fn.has("wsl") == 0 and vim.fn.has("mac") == 0 then
	local path = vim.env.PATH
	vim.env.PATH = ""
	check_yank({ REX_BLOCK = "b1" })

	local bin = vim.fn.tempname()
	vim.fn.mkdir(bin)
	for _, name in ipairs({ "wl-copy", "wl-paste", "xclip" }) do
		assert(vim.uv.fs_symlink(vim.v.progpath, bin .. "/" .. name))
	end
	vim.env.PATH = bin
	local socket = bin .. "/wayland"
	check_yank({ REX_BLOCK = "b1", WAYLAND_DISPLAY = socket })
	-- Neovim probes xsel by reading the clipboard. Setup must never run it.
	vim.fn.writefile({ "#!/bin/sh", 'echo called > "$0.called"', "exit 1" }, bin .. "/xsel")
	vim.fn.setfperm(bin .. "/xsel", "rwx------")
	check_yank({ REX_BLOCK = "b1", DISPLAY = ":58793" })
	assert(not vim.uv.fs_stat(bin .. "/xsel.called"), "Setup read the X11 clipboard")
	local listener = vim.uv.new_pipe(false)
	assert(listener:bind(socket))
	assert(listener:listen(1, function() end))
	setup({ REX_BLOCK = "b1", WAYLAND_DISPLAY = socket }, nil)
	assert(vim.g.clipboard == nil, "Keep native Wayland clipboard in Rex")
	listener:close()
	vim.fn.delete(bin, "rf")
	vim.env.PATH = path
end

check_yank({ SSH_CONNECTION = "1 2 3 4" })

-- The terminal never answers the OSC 52 read (like Windows Terminal): paste
-- falls back to the last yank, and later pastes skip the read.
local start = vim.uv.hrtime()
vim.cmd("normal! p")
vim.cmd("normal! p")
local elapsed_ms = (vim.uv.hrtime() - start) / 1e6
assert(elapsed_ms < 2000, "Paste waited too long: " .. elapsed_ms .. "ms")
local lines = vim.api.nvim_buf_get_lines(0, 0, -1, false)
assert(#lines == 3 and lines[3] == "clipboard-test", "Unexpected paste: " .. vim.inspect(lines))

print("PASS: local keeps detection, tmux is preserved, SSH, Rex and remote Herdr copy via OSC 52 and paste falls back to the last yank")
