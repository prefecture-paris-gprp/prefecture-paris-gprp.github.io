-- Ajoute l'appli « Préfecture » à lb-phone. L'appli affiche la version portable du site
-- (connexion par identifiant et mot de passe, créés sur le site : Version portable).
local resource = GetCurrentResourceName()

local function addApp()
  local ok, added, err = pcall(function()
    return exports['lb-phone']:AddCustomApp({
      identifier = Config.Identifier,
      name = Config.Name,
      description = Config.Description,
      developer = Config.Developer,
      defaultApp = Config.DefaultApp,
      size = 2048,
      ui = resource .. '/ui/index.html',
      icon = ('https://cfx-nui-%s/ui/icon.png'):format(resource),
      fixBlur = true,
    })
  end)
  if not ok then
    print(('^1[%s] lb-phone ne propose pas AddCustomApp : %s^0'):format(resource, tostring(added)))
  elseif added == false then
    print(('^1[%s] Appli non ajoutée : %s^0'):format(resource, tostring(err)))
  end
end

CreateThread(function()
  while GetResourceState('lb-phone') ~= 'started' do Wait(500) end
  addApp()
end)

-- lb-phone redémarré : l'appli est ajoutée de nouveau.
AddEventHandler('onResourceStart', function(res)
  if res == 'lb-phone' then
    CreateThread(function() Wait(1000) addApp() end)
  end
end)

-- Adresse du site transmise à la page de l'appli.
RegisterNUICallback('prefecture:config', function(_, cb) cb({ url = Config.Url }) end)
