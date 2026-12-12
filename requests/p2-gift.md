# p2-gift (claude/ws-gift)

Shared-file edits: none (only src/features/boxes, src/assets/boxes/gift, scripts/boxes-*, scripts/lib/opener-entry.ts, tests/boxes-*).
Release-plan lines: none (client only, no candidate).
Capability map: gift box renderer | renderer.ts BOX_RENDERER='gift' | n/a (design value unchanged) | opener, editor picker, demo switcher, shelf |
  demo + live use the same client renderer | boxes-gift/types/hero/motion tests | none | see owner questions | backend/unified/evidence/unified/p2_gift/ | this branch

Owner questions
- Per-type touch at the opening (my pick, easy to change in variants.ts GIFT_FX): gold = coins + coin chime, silver = ice glints + crystal chime,
  copper = hearts + bells. The opening light takes the type's metal colour (gold / pale silver / copper).
- Old boxes with other type values (parcel, trophy, hanukkah, festive, brand) open as one of the three and show it as chosen in the editor.
