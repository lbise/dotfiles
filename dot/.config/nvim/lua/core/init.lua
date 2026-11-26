local setup = function()
    require('core.tools')
    require('core.tmux').setup()
    require('core.clipboard').setup()
    require('core.config')
    require('core.filetypes')

    -- Setup plugin manager if needed
    require('core.bootstrap').bootstrap()
    require('plugins')

    require('core.mappings')

    require('core.theme').apply()
end

setup()
