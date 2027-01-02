fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'prefecture_phone'
description 'Appli « Préfecture » pour lb-phone : ouvre la version portable du site de la Préfecture.'
version '1.0.0'

shared_script 'config.lua'
client_script 'client.lua'

files {
  'ui/index.html',
  'ui/icon.png',
}

dependency 'lb-phone'
