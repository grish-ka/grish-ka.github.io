OriginLoader
############

OriginLoader is a mod loader for Minecraft **rd-132211** ("RubyDung"), the very first version of
the game. It loads mod jars from ``.minecraft/mods`` and gives them hooks into world generation,
textures, input, rendering, menus and block events, without patching the engine.

Features
********

* **Mod loading:** every jar in ``.minecraft/mods`` loads into one shared class loader, so mods can
  depend on each other. Metadata comes from ``origin.json``.
* **Engine events:** HUD and world rendering, keyboard and mouse, block place and break, game
  ticks, screen opening and post-init hooks.
* **Menus and screens:** a title screen, a pause menu and a mods list, plus a screen API (buttons,
  text fields, a built-in font) that mods use for their own menus.
* **Textures and blocks:** mod textures are baked into the terrain atlas, and mods add their own
  tiles and world generators.

Bundled mods
************

The portable download comes with three example mods:

+------------------------+----------------------------------------------------------------------+
| Mod                    | What it does                                                         |
+========================+======================================================================+
| **itemAPI**            | Items, stacks, a 36-slot inventory with a hotbar, an inventory       |
|                        | screen with tooltips, and a creative mode with every item.           |
+------------------------+----------------------------------------------------------------------+
| **Origin Multiplayer** | A dedicated server and a multiplayer client: a shared world, other   |
|                        | players with name tags, chat and a player list.                      |
+------------------------+----------------------------------------------------------------------+
| **helloMod**           | A minimal example that adds a custom block through world generation. |
+------------------------+----------------------------------------------------------------------+

Getting started
***************

#. Download the **Portable** zip below and unzip it anywhere. You need Java 17 or newer.
#. Run ``run.bat`` (Windows) or ``./run.sh`` (Linux, macOS).
#. Put extra mods in ``.minecraft/mods``.

To host a multiplayer game, run ``run-server.bat`` or ``./run-server.sh`` from the same folder.
Players join from the title screen with **Multiplayer**.

To write mods, download the **MDK** zip: a ready-to-build Gradle template. The documentation lives in
the repository's `docs folder <https://github.com/grish-ka/OriginLoader/tree/main/docs>`_.

Releases
********

.. raw:: html

   <div class="release-tracker"
        data-repo="grish-ka/OriginLoader"
        data-primary-asset="Portable.*\.zip$"
        data-asset-labels='{"Portable.*\\.zip$": "Game (portable)", "MDK.*\\.zip$": "Mod Development Kit", "^itemAPI": "itemAPI mod", "^originMultiplayer": "Origin Multiplayer mod / server", "^helloMod": "helloMod example"}'>
     <noscript>
       <p>See the releases on <a href="https://github.com/grish-ka/OriginLoader/releases">GitHub</a>.</p>
     </noscript>
   </div>

`Browse every OriginLoader build <../releases.html#/OriginLoader>`_ on the Releases page.

**Stable** releases are tested builds. **Pre-releases** are alphas and betas. **Nightly** is an
automatic build of the newest code, replaced on every change: it may break.

.. github::

    You can find the source code for this project here:

    `grish-ka/OriginLoader <https://github.com/grish-ka/OriginLoader>`_
