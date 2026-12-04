# Public website update (1 Dec 2026)

Files changed: `index.html`, `style.css`, `script.js`, `js/pages/guest-content.js`, `js/pages/admin-events.js`.
No database rules, storage rules, indexes or Cloud Functions changed - nothing to deploy except the website files.

## Home / hero
* The yellow line under the location now spans the whole location text (pin icon to "(Bihar)").
* "WHAT DEFINES US" is now a yellow badge, same style as "WHO WE ARE", "LIFE AT BCC", "OUR ACHIEVERS"...
* "A Legacy of Academic Excellence" bar: the sentence on the right is centred in its area.
* Phone: the welcome block (WELCOME TO, logo, location, tagline, text) now sits in the clear top area of the hero.
* Phone: the translucent tap flash on the hero is removed (tap-highlight off, hero text not selectable).

## Header navigation
* The active link is now a yellow-bordered pill with a soft yellow fill.
* Fixed: "Events" never became active while scrolling. The scroll-spy was rewritten (position based) so Home > About > Facilities > Results > Events > Contact all highlight correctly.

## Events
* Layout: row 1 = ONE centred "Prize Distribution" card; row 2 = Sports, Cultural Events, Extracurricular; row 3 = Crafting, Cooking, Annual Function.
* Admin > Website Events: add an event named **Prize Distribution** and upload its photos (the name is also in the suggestion list).
  The website always puts it alone in the first row, whatever its Position number. Until you add it, a placeholder card is shown.
* Database: no change - it uses the existing `site_events` collection, rules and storage path.

## Fonts
* Reverted: the website uses its original fonts everywhere (Montserrat / Space Mono were removed).
