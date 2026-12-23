-- Clipboard provider selection. See docs/clipboard.md.
--
-- Local sessions use the machine's clipboard tool. SSH and provider-less Rex sessions copy through
-- the terminal with OSC 52; paste reads the terminal clipboard only if the
-- terminal answers OSC 52 reads (e.g. Ghostty with clipboard-read = allow).
-- Otherwise `p` pastes the last yank and the terminal's own paste key
-- (Ctrl+Shift+V) is the way to paste from the system clipboard.
local M = {}

local READ_TIMEOUT_MS = 1000

local function osc52_provider()
	local osc52 = require("vim.ui.clipboard.osc52")
	local cache = {}
	local read_supported = true

	local function copy(reg)
		local send = osc52.copy(reg)
		return function(lines, regtype)
			cache[reg] = { lines, regtype }
			send(lines)
		end
	end

	local function read(reg)
		local contents
		local id = vim.api.nvim_create_autocmd("TermResponse", {
			callback = function(ev)
				local encoded = ev.data.sequence:match("\027%]52;%w?;([A-Za-z0-9+/=]*)")
				if encoded then
					contents = vim.base64.decode(encoded)
					return true
				end
			end,
		})
		vim.api.nvim_ui_send(string.format("\027]52;%s;?\027\\", reg == "+" and "c" or "p"))
		vim.wait(READ_TIMEOUT_MS, function()
			return contents ~= nil
		end)
		if contents == nil then
			pcall(vim.api.nvim_del_autocmd, id)
		end
		return contents
	end

	local function paste(reg)
		return function()
			local cached = cache[reg] or { {}, "v" }
			if not read_supported then
				return cached
			end
			local contents = read(reg)
			if contents == nil then
				-- The terminal ignores OSC 52 reads; do not ask again this session.
				read_supported = false
				return cached
			end
			-- Keep the register type (e.g. linewise) when the text came from us.
			if contents == table.concat(cached[1], "\n") then
				return cached
			end
			return vim.split(contents, "\n")
		end
	end

	return {
		name = "osc52",
		copy = { ["+"] = copy("+"), ["*"] = copy("*") },
		paste = { ["+"] = paste("+"), ["*"] = paste("*") },
	}
end

-- WSLg sets WAYLAND_DISPLAY, and Neovim would pick wl-copy if it is installed.
-- Talk to the Windows clipboard directly instead.
local function wsl_provider()
	if vim.fn.executable("win32yank.exe") == 1 then
		return "win32yank"
	end
	-- Slower fallback without win32yank.exe; install it for faster, UTF-8-safe paste.
	return {
		name = "wsl-clip",
		copy = { ["+"] = { "clip.exe" }, ["*"] = { "clip.exe" } },
		paste = {
			["+"] = { "powershell.exe", "-NoLogo", "-NoProfile", "-Command", "[Console]::Out.Write((Get-Clipboard -Raw) -replace \"`r\", \"\")" },
			["*"] = { "powershell.exe", "-NoLogo", "-NoProfile", "-Command", "[Console]::Out.Write((Get-Clipboard -Raw) -replace \"`r\", \"\")" },
		},
	}
end

local function is_remote()
	if vim.env.SSH_CONNECTION ~= nil or vim.env.SSH_CLIENT ~= nil or vim.env.SSH_TTY ~= nil then
		return true
	end
	-- Herdr starts remote terminals through herdr-core, not an SSH login, so SSH_*
	-- is unset there. WSL and the Wayland desktop are the local Herdr machines.
	return vim.env.HC_TERMINAL_ID ~= nil and vim.env.WAYLAND_DISPLAY == nil and vim.fn.has("wsl") == 0
end

-- Rex shells can outlive their display. Check the connection, not clipboard contents.
local function rex_needs_osc52()
	local function installed(name)
		return vim.fn.executable(name) == 1
	end

	-- Preserve Neovim's Wayland priority, but don't call its X11 detection:
	-- it runs xsel -o -b, which can block or consume a one-use clipboard.
	local socket
	if (vim.env.WAYLAND_DISPLAY or "") ~= ""
		and ((installed("wl-copy") and installed("wl-paste")) or (installed("waycopy") and installed("waypaste")))
	then
		if vim.env.WAYLAND_SOCKET then
			return false
		end
		socket = vim.env.WAYLAND_DISPLAY
		if socket:sub(1, 1) ~= "/" then
			socket = (vim.env.XDG_RUNTIME_DIR or "") .. "/" .. socket
		end
	elseif (vim.env.DISPLAY or "") ~= "" and (installed("xsel") or installed("xclip")) then
		if installed("xdpyinfo") then
			return vim.system({ "xdpyinfo" }, { stdout = false, stderr = false }):wait(500).code ~= 0
		end
		local number = vim.env.DISPLAY:match("^:(%d+)")
		if not number then
			return false
		end
		socket = "/tmp/.X11-unix/X" .. number
	else
		local provider = vim.fn["provider#clipboard#Executable"]()
		return provider == "" or provider == "OSC 52"
	end

	local pipe = vim.uv.new_pipe(false)
	local connected
	pipe:connect(socket, function(err)
		connected = not err
	end)
	vim.wait(500, function()
		return connected ~= nil
	end)
	pipe:close()
	return not connected
end

function M.setup()
	if vim.g.clipboard ~= nil then
		-- core.tmux already chose the tmux provider, or the user set one.
		return
	end
	if is_remote() then
		-- Also avoids xclip over X forwarding, whose DISPLAY goes stale on reconnect.
		vim.g.clipboard = osc52_provider()
	elseif vim.fn.has("wsl") == 1 then
		vim.g.clipboard = wsl_provider()
	elseif vim.env.REX_BLOCK ~= nil and rex_needs_osc52() then
		vim.g.clipboard = osc52_provider()
		-- Reload any cached detection with our last-yank paste fallback.
		vim.g.loaded_clipboard_provider = nil
		vim.cmd.runtime("autoload/provider/clipboard.vim")
	end
	-- Otherwise keep Neovim's detection (wl-copy on the Arch desktop).
end

return M
