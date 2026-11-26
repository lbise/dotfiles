-- The colour scheme follows the Herdr app's theme (Settings > Look). Herdr's leo-tabs
-- mod records the picked theme's name in dot/.config/herdr-app/settings.json, beside
-- this config in the dotfiles, so every machine gets it with the dotfiles.
local M = {}

-- Herdr theme (dot/.config/herdr-app/themes/<name>.json) -> Neovim scheme. Each
-- theme's terminal background is the scheme's, so Neovim fills its pane seamlessly.
local schemes = {
	["graphite-jade"] = {
		scheme = "tokyonight-night",
		-- The desktop's graphite under Tokyo Night's syntax colours (see tokyonight's on_colors).
		colors = { bg = "#1b1d24", bg_dark = "#16181d", bg_dark1 = "#121418", bg_highlight = "#272a34" },
	},
	["tokyonight-moon"] = { scheme = "tokyonight-moon" },
	["kanagawa-dragon"] = { scheme = "kanagawa-dragon" },
	["gruvbox-material"] = { scheme = "gruvbox-material", g = { gruvbox_material_background = "soft" } },
	["everforest"] = { scheme = "everforest", g = { everforest_background = "medium" } },
	["catppuccin-macchiato"] = { scheme = "catppuccin-macchiato" },
}
local fallback = { scheme = "tokyonight" }

--- The Herdr theme's name, or nil when the settings are not where the dotfiles put them.
function M.herdr_theme()
	local path = vim.fn.resolve(vim.fn.stdpath("config")) .. "/../herdr-app/settings.json"
	local ok, lines = pcall(vim.fn.readfile, path)
	if not ok then
		return nil
	end
	local decoded, data = pcall(vim.json.decode, table.concat(lines, "\n"))
	if not decoded or type(data) ~= "table" then
		return nil
	end
	local theme = data.theme
	if type(theme) == "table" then
		theme = theme.dark
	end
	return type(theme) == "string" and theme or nil
end

--- Applies the matching scheme. `vim.g.leo_theme_colors` carries palette overrides.
function M.apply()
	local entry = schemes[M.herdr_theme()] or fallback
	for key, value in pairs(entry.g or {}) do
		vim.g[key] = value
	end
	vim.g.leo_theme_colors = entry.colors
	vim.cmd.colorscheme(entry.scheme)
end

return M
