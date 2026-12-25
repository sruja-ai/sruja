# Changelog

## [0.11.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.11.0...sruja-v0.11.1) (2026-12-25)


### Bug Fixes

* **adoption:** keep the drawing still as an example opens with reduced motion ([#715](https://github.com/sruja-ai/sruja/issues/715)) ([037bef2](https://github.com/sruja-ai/sruja/commit/037bef280d97fb6961cbaaf9803aedfabc9d6515))
* **adoption:** show the diagram first after "Try a review" on a phone ([#707](https://github.com/sruja-ai/sruja/issues/707)) ([b15e9a7](https://github.com/sruja-ai/sruja/commit/b15e9a78e9a18f65f0ccbab6acf7e94e36c37f17))
* **canvas:** join two blocks with the first touch drag ([#706](https://github.com/sruja-ai/sruja/issues/706)) ([6a8fea9](https://github.com/sruja-ai/sruja/commit/6a8fea93e0a6bdbf8379b813c62286d1fde3f558))
* **canvas:** keep a name box open when the browser tab is switched ([#713](https://github.com/sruja-ai/sruja/issues/713)) ([75e0fe4](https://github.com/sruja-ai/sruja/commit/75e0fe4a33b3ae58a7af3863c66b2942d2960c41))
* **ci:** make the example architecture check run in other repositories ([#719](https://github.com/sruja-ai/sruja/issues/719)) ([003a2e8](https://github.com/sruja-ai/sruja/commit/003a2e89f88cadda35183ed83d8bbe370b8b49b5))
* **library:** exclude empty diagrams from Needs attention ([#728](https://github.com/sruja-ai/sruja/issues/728)) ([7b484d9](https://github.com/sruja-ai/sruja/commit/7b484d966c7beb3b4595761e9cacd30427524942))
* **review:** move the focus into Properties after "change packs" ([#694](https://github.com/sruja-ai/sruja/issues/694)) ([dcad57c](https://github.com/sruja-ai/sruja/commit/dcad57c78d13f24436e55b676f2e9d6790314708))
* **saving:** keep text still being typed when the page is reloaded or closed ([#678](https://github.com/sruja-ai/sruja/issues/678)) ([946dd5f](https://github.com/sruja-ai/sruja/commit/946dd5ffa5240742be99db42ca27fe4e405ac9bd))
* **share:** keep one version number in the name of an opened version ([#682](https://github.com/sruja-ai/sruja/issues/682)) ([77eb573](https://github.com/sruja-ai/sruja/commit/77eb57333dba01c4927a8b2d2448bd339e803bd8))
* **startup:** show a message and a Reload when a core script does not load ([#674](https://github.com/sruja-ai/sruja/issues/674)) ([f1c05c9](https://github.com/sruja-ai/sruja/commit/f1c05c92252a33a5500da91dd403a0870deec107)), closes [#656](https://github.com/sruja-ai/sruja/issues/656)
* **ui:** give the focus back after a press in a sheet that is still loading ([#693](https://github.com/sruja-ai/sruja/issues/693)) ([ea76586](https://github.com/sruja-ai/sruja/commit/ea765866323f59d320a7012a05789575a6bc8416))
* **ui:** give the focus back to More when a sheet opened from it closes ([#686](https://github.com/sruja-ai/sruja/issues/686)) ([6507925](https://github.com/sruja-ai/sruja/commit/6507925a61c9033e496e90e6386430002988f92e))
* **ui:** keep the focus in a sheet when someone presses beside it ([#688](https://github.com/sruja-ai/sruja/issues/688)) ([da8ac35](https://github.com/sruja-ai/sruja/commit/da8ac35404916d0acec654fc0bd86ea348426955))
* **ui:** say when an outline line reads as a sentence ([#708](https://github.com/sruja-ai/sruja/issues/708)) ([38f8289](https://github.com/sruja-ai/sruja/commit/38f8289552d6c7949492e63ca28ba8f3db4cb24b))

## [0.11.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.10.0...sruja-v0.11.0) (2026-12-24)


### Features

* **blocks:** add, update and save block libraries in the browser ([#591](https://github.com/sruja-ai/sruja/issues/591)) ([e4ec995](https://github.com/sruja-ai/sruja/commit/e4ec995c2ff1df493f9e7a56c3b501a437f1dcf5))
* **blocks:** choose the shape of a custom block type ([#640](https://github.com/sruja-ai/sruja/issues/640)) ([1e5dd1d](https://github.com/sruja-ai/sruja/commit/1e5dd1d062728cf3b5815dedd57b0809c2e2a21a))
* **blocks:** offer a General kind for concepts no built-in type describes ([#642](https://github.com/sruja-ai/sruja/issues/642)) ([d64f658](https://github.com/sruja-ai/sruja/commit/d64f658b60054b03eedeec5e6b52bfe42ee25d0c))
* **brand:** restore Sruja wordmark and add social preview meta tags ([#543](https://github.com/sruja-ai/sruja/issues/543)) ([06820f4](https://github.com/sruja-ai/sruja/commit/06820f400f4676f78cc280d80bfc445fdc8528ee))
* **canvas:** describe each sample and drop New system on a blank system ([#485](https://github.com/sruja-ai/sruja/issues/485)) ([3a4dbe8](https://github.com/sruja-ai/sruja/commit/3a4dbe857f3cb522f082f24794d8e171b56cb7d1)), closes [#470](https://github.com/sruja-ai/sruja/issues/470)
* **canvas:** draw a custom block type in the shape its diagram names ([#634](https://github.com/sruja-ai/sruja/issues/634)) ([0cc62e6](https://github.com/sruja-ai/sruja/commit/0cc62e66db2cb97ed422d9ba3d45e58eb7186ac6))
* **canvas:** start a connection from the selected block with Shift+L ([#540](https://github.com/sruja-ai/sruja/issues/540)) ([3516e87](https://github.com/sruja-ai/sruja/commit/3516e87ace106480566c643ecce107d71e836962))
* **cli:** check a versioned block library and preview adding it ([#575](https://github.com/sruja-ai/sruja/issues/575)) ([f290118](https://github.com/sruja-ai/sruja/commit/f29011814b05d00b4843023858ab2cc22c23346f))
* **cli:** compare a resource inventory with a diagram ([#600](https://github.com/sruja-ai/sruja/issues/600)) ([194672c](https://github.com/sruja-ai/sruja/commit/194672ce33bdc0150d5be031b09c0d436558c885))
* **clipboard:** bring custom block types along when blocks are pasted into another diagram ([#641](https://github.com/sruja-ai/sruja/issues/641)) ([13ab0f5](https://github.com/sruja-ai/sruja/commit/13ab0f59b6c8babff26cc3b9ad4f25adcfb179dc))
* **compare:** compare a resource inventory in the browser ([#616](https://github.com/sruja-ai/sruja/issues/616)) ([d3f2435](https://github.com/sruja-ai/sruja/commit/d3f24355e113e16a48725b8c669588acfd73d15e))
* **compare:** list the blocks and connections that differ between two designs ([#536](https://github.com/sruja-ai/sruja/issues/536)) ([e8bf787](https://github.com/sruja-ai/sruja/commit/e8bf7876e3bc5ecc13aef30599ac822be4223be5))
* **compare:** show the differences between two designs on the diagram ([#550](https://github.com/sruja-ai/sruja/issues/550)) ([7616043](https://github.com/sruja-ai/sruja/commit/761604348897d2d31c8876611afb5c52185919d2))
* **context:** explore system diagrams, journeys and dependencies from CLI and MCP ([#325](https://github.com/sruja-ai/sruja/issues/325)) ([23de1ff](https://github.com/sruja-ai/sruja/commit/23de1ff64b1e7a25498e95083e05c3cf7160d90f))
* **context:** trace component URLs and downstream connections through MCP ([#336](https://github.com/sruja-ai/sruja/issues/336)) ([35f7567](https://github.com/sruja-ai/sruja/commit/35f7567033fdc4e104e4a5f91689ec7439c05d13))
* **help:** find the guides from the Help sheet ([#624](https://github.com/sruja-ai/sruja/issues/624)) ([d7fd296](https://github.com/sruja-ai/sruja/commit/d7fd2965717bb7c608ea04db036991eb6521b036))
* **library:** find and open a listed system from the Workspace ([#606](https://github.com/sruja-ai/sruja/issues/606)) ([1a03da5](https://github.com/sruja-ai/sruja/commit/1a03da5993ab4349a1092772ffdeba3741207f74))
* **library:** list the systems that need attention, and why ([#629](https://github.com/sruja-ai/sruja/issues/629)) ([b7d0894](https://github.com/sruja-ai/sruja/commit/b7d08943cd62ede58ce6f052edb32d06a3be2f1b))
* **links:** attach links to a flow ([#570](https://github.com/sruja-ai/sruja/issues/570)) ([0a943b1](https://github.com/sruja-ai/sruja/commit/0a943b1e20e184b132d53807f01407329e1af57e)), closes [#569](https://github.com/sruja-ai/sruja/issues/569)
* **links:** show everything a link touches and what depends on it ([#583](https://github.com/sruja-ai/sruja/issues/583)) ([140d4b9](https://github.com/sruja-ai/sruja/commit/140d4b9c6715e21e01d4a751675287a88bc476f3))
* **links:** show where else a link is used in the diagram ([#559](https://github.com/sruja-ai/sruja/issues/559)) ([0d0c61f](https://github.com/sruja-ai/sruja/commit/0d0c61f9e5b5216d0973b4b5ffd08b95cceeb2db))
* **onboarding:** offer a walkthrough of a first review ([#453](https://github.com/sruja-ai/sruja/issues/453)) ([fc2f68a](https://github.com/sruja-ai/sruja/commit/fc2f68ac9eb4190dfa0229be98cacd04ed4b5b0f))
* **policies:** say where a policy check comes from and who owns it ([#625](https://github.com/sruja-ai/sruja/issues/625)) ([b5793e4](https://github.com/sruja-ai/sruja/commit/b5793e45875523fedddebff439c9bc4018aa7018))
* **policies:** write and change review policies in the browser ([#597](https://github.com/sruja-ai/sruja/issues/597)) ([a1a133f](https://github.com/sruja-ai/sruja/commit/a1a133f110fc8f9ddebe513e772cf649284e9a97))
* **properties:** attach links to outside records to blocks, connections and diagrams ([#530](https://github.com/sruja-ai/sruja/issues/530)) ([6e53dc0](https://github.com/sruja-ai/sruja/commit/6e53dc0f2f1956231ba08edec58f2b3b585b9f5b))
* **resources:** keep confirmed resource matches in the diagram ([#607](https://github.com/sruja-ai/sruja/issues/607)) ([4994054](https://github.com/sruja-ai/sruja/commit/4994054ed8979442d951efdc2b25aca759afc833))
* **review:** add, update and remove a team policy in the diagram's review ([#594](https://github.com/sruja-ai/sruja/issues/594)) ([5ac7aab](https://github.com/sruja-ai/sruja/commit/5ac7aab0396d8cf25cbda4ab47861931f1512ba1))
* **review:** keep a team's review rules with the diagram ([#587](https://github.com/sruja-ai/sruja/issues/587)) ([0593672](https://github.com/sruja-ai/sruja/commit/059367261116d607da49751fc4f945d9dfeda57d))
* **review:** separate deployment assumptions from conceptual design questions ([#533](https://github.com/sruja-ai/sruja/issues/533)) ([c1e73a8](https://github.com/sruja-ai/sruja/commit/c1e73a837e4468f70b81ae3270ca20a6163fa2d7))
* **rules:** declare the kind of every core rule explicitly ([#419](https://github.com/sruja-ai/sruja/issues/419)) ([61c67bc](https://github.com/sruja-ai/sruja/commit/61c67bc9b410e524f730abb553fe2b45f64ac889))
* **share:** add a searchable Workspace directory of team links ([#585](https://github.com/sruja-ai/sruja/issues/585)) ([5a1895a](https://github.com/sruja-ai/sruja/commit/5a1895a76e3fb1a809afd3b1e21fe2f70a1fba7f))
* **share:** choose who can open a team link ([#619](https://github.com/sruja-ai/sruja/issues/619)) ([d88392c](https://github.com/sruja-ai/sruja/commit/d88392c87e27e7a9be96fd4075cd3da625ef8394))
* **share:** keep a team link to named readers ([#609](https://github.com/sruja-ai/sruja/issues/609)) ([2a3b91a](https://github.com/sruja-ai/sruja/commit/2a3b91a0573b0e10de8e0711a3ea8f10b6e3d344))
* **share:** keep feedback threads with a team link ([#615](https://github.com/sruja-ai/sruja/issues/615)) ([d6b4d65](https://github.com/sruja-ai/sruja/commit/d6b4d652b4f511a67be40b417136cd992aed25db))
* **share:** let an owner add publishers and hand a team link over ([#596](https://github.com/sruja-ai/sruja/issues/596)) ([204d32f](https://github.com/sruja-ai/sruja/commit/204d32ff3548b72e9dc9da1ec1948757b64f6b56))
* **share:** let an owner list a team link in the Workspace directory ([#598](https://github.com/sruja-ai/sruja/issues/598)) ([8aa4eb0](https://github.com/sruja-ai/sruja/commit/8aa4eb039cb4e2dc11a8907648c10601054deb88))
* **share:** show and change who may publish to a team link ([#613](https://github.com/sruja-ai/sruja/issues/613)) ([74abc18](https://github.com/sruja-ai/sruja/commit/74abc184f8d46f053edd27b46414e5597f90d222))
* **skills:** add portable Sruja skill and MCP capability helper ([#514](https://github.com/sruja-ai/sruja/issues/514)) ([c338a1b](https://github.com/sruja-ai/sruja/commit/c338a1b953dc739c5655d53cb211c06c2071528c))
* **standalone:** package the editor as a versioned offline bundle ([#424](https://github.com/sruja-ai/sruja/issues/424)) ([2dfba1c](https://github.com/sruja-ai/sruja/commit/2dfba1cae655496508da8bc0e600187b7affe4b8))
* **systems:** name an untitled system after its main diagram ([#546](https://github.com/sruja-ai/sruja/issues/546)) ([90ca96a](https://github.com/sruja-ai/sruja/commit/90ca96a476a0ef61cb560d2bc3f799d6b2de8122)), closes [#545](https://github.com/sruja-ai/sruja/issues/545)
* **timeline:** add Architecture timeline dialog and More menu entry ([#556](https://github.com/sruja-ai/sruja/issues/556)) ([06f92d1](https://github.com/sruja-ai/sruja/commit/06f92d1c2fdf59ecdcf8c212c2a583b9c7bfa90f))
* **timeline:** add revision timeline and diff data layer ([#551](https://github.com/sruja-ai/sruja/issues/551)) ([e51a93a](https://github.com/sruja-ai/sruja/commit/e51a93a1b819ce3083c2ada1d7898c4e8c881d1e))
* **tooling:** explain reservations and flag potential stale claims ([#439](https://github.com/sruja-ai/sruja/issues/439)) ([ce3c720](https://github.com/sruja-ai/sruja/commit/ce3c7207e7d216305a6ef53ad8f86f4531410bf0))
* **tooling:** prioritize product tasks over routine maintenance ([#460](https://github.com/sruja-ai/sruja/issues/460)) ([ebcd417](https://github.com/sruja-ai/sruja/commit/ebcd417b603124c2a85445e3afc87d3c89ddd63a))
* **tooling:** shortlist ready tasks and read one issue at a time ([#414](https://github.com/sruja-ai/sruja/issues/414)) ([afb94ea](https://github.com/sruja-ai/sruja/commit/afb94ea6d27c80c1afac98207792657100c07af3))


### Bug Fixes

* **a11y:** raise team group contrast, wire palette tabs, and name compact switcher ([#526](https://github.com/sruja-ai/sruja/issues/526)) ([fec61be](https://github.com/sruja-ai/sruja/commit/fec61be88f3f3fc3d8c49698252b82f8316dc6a2))
* **blocks:** keep the actions and Shape on show in the form of a block type ([#648](https://github.com/sruja-ai/sruja/issues/648)) ([#668](https://github.com/sruja-ai/sruja/issues/668)) ([da0902f](https://github.com/sruja-ai/sruja/commit/da0902f6da29767ce9bda10b981bca049941aeff))
* **build:** keep the Firestore library out of the page's type check ([#604](https://github.com/sruja-ai/sruja/issues/604)) ([718197f](https://github.com/sruja-ai/sruja/commit/718197f89770c114f2e3472791fb2eef78c01ad6))
* **canvas:** distinguish default service settings from verified deployment facts ([#527](https://github.com/sruja-ai/sruja/issues/527)) ([f506837](https://github.com/sruja-ai/sruja/commit/f50683769d0027ffe0069e19f61058675d151db1))
* **canvas:** fit wide diagrams below the manual zoom limit ([#334](https://github.com/sruja-ai/sruja/issues/334)) ([8007c76](https://github.com/sruja-ai/sruja/commit/8007c767c503f89ef05d6a7674e5047542e4b6a7))
* **canvas:** group zoom readout with canvas zoom controls ([#525](https://github.com/sruja-ai/sruja/issues/525)) ([10e4905](https://github.com/sruja-ai/sruja/commit/10e490543db5d4452d09142c12cf0c5471a91b8a))
* **canvas:** hang the drill-down mark on the block's bottom edge and keep marks off zoomed-out blocks ([#444](https://github.com/sruja-ai/sruja/issues/444)) ([8db3cea](https://github.com/sruja-ai/sruja/commit/8db3cea79c2787b5c804787d81674dae3aa3363a))
* **canvas:** preserve metadata when pasting blocks ([#535](https://github.com/sruja-ai/sruja/issues/535)) ([9c0bfa3](https://github.com/sruja-ai/sruja/commit/9c0bfa37ccca102fa3b9982f1e42cbbbb017f65d))
* **canvas:** put a badge's question list away when a tap opens Review over it ([#488](https://github.com/sruja-ai/sruja/issues/488)) ([0ca55a7](https://github.com/sruja-ai/sruja/commit/0ca55a776aa297bca4efc4f56cb4125e3836ebda)), closes [#440](https://github.com/sruja-ai/sruja/issues/440)
* **canvas:** route a connection round a block it does not join ([#652](https://github.com/sruja-ai/sruja/issues/652)) ([bb0fabb](https://github.com/sruja-ai/sruja/commit/bb0fabb22afd3667e260fcb9ddcccd1ac2a55c18))
* **canvas:** say one open question, and how many levels above a stand-in stands ([#479](https://github.com/sruja-ai/sruja/issues/479)) ([3c33417](https://github.com/sruja-ai/sruja/commit/3c33417c0756b2c7ce9216adf8d1987f18f9439b))
* **canvas:** seed the quick-add from a held way key and end its hold ([#457](https://github.com/sruja-ai/sruja/issues/457)) ([7e8834f](https://github.com/sruja-ai/sruja/commit/7e8834fdcfbc8bb7a1dfe8aa2e736003483760f5)), closes [#330](https://github.com/sruja-ai/sruja/issues/330)
* **ci:** make the coverage gate fail without shell errexit ([#426](https://github.com/sruja-ai/sruja/issues/426)) ([aa6c697](https://github.com/sruja-ai/sruja/commit/aa6c697cc6df648095057a8bb7bd8fb63e7f7f98))
* **custom-blocks:** change a defined block type in place ([#586](https://github.com/sruja-ai/sruja/issues/586)) ([cb3ad03](https://github.com/sruja-ai/sruja/commit/cb3ad03506e0e3b8e5f0b1012e3db11a8851ad25))
* **dialog:** keep the focus in a dialog when the control that had it goes away ([#631](https://github.com/sruja-ai/sruja/issues/631)) ([b58dafa](https://github.com/sruja-ai/sruja/commit/b58dafa48eeda4f7841745df71d654cdff575357))
* **dossier:** call a block by its type's label, never its key ([#478](https://github.com/sruja-ai/sruja/issues/478)) ([2d2b151](https://github.com/sruja-ai/sruja/commit/2d2b151e483e6b3c1977ada487b37c1dad9e41a3))
* **examples:** let an example take the place of a first visit's blank system ([#490](https://github.com/sruja-ai/sruja/issues/490)) ([6d9efa9](https://github.com/sruja-ai/sruja/commit/6d9efa9f676d881a5d5d104d6306133f399fe0af))
* **header:** keep the Diagram bar on one row and name the system once ([#498](https://github.com/sruja-ai/sruja/issues/498)) ([bd92a24](https://github.com/sruja-ai/sruja/commit/bd92a24a3242c0f9ae90f66ca8b101a340594285))
* **header:** keep the keyboard focus in the dialogs the system switcher opens ([#504](https://github.com/sruja-ai/sruja/issues/504)) ([59ac066](https://github.com/sruja-ai/sruja/commit/59ac066a9d58298ff3c4f1182219ca35b02f226f))
* **import:** preserve YAML keys after tab indentation ([#343](https://github.com/sruja-ai/sruja/issues/343)) ([7ec1081](https://github.com/sruja-ai/sruja/commit/7ec10819d0264a1d469c73be4136e9b868c5e07d))
* **legend:** anchor the key to its trigger, keep the view still, and put it away with Escape or a reload ([#413](https://github.com/sruja-ai/sruja/issues/413)) ([16722d1](https://github.com/sruja-ai/sruja/commit/16722d12eda7dd136b7ef9611efd215b908e7c98))
* **library:** keep Library open and focus row Actions on Enter rename ([#516](https://github.com/sruja-ai/sruja/issues/516)) ([4f15723](https://github.com/sruja-ai/sruja/commit/4f157234c9d048c68478c25630b1c20fce698b73))
* **links:** shorten long URL tooltips and add scroll cues for place lists ([#568](https://github.com/sruja-ai/sruja/issues/568)) ([9321033](https://github.com/sruja-ai/sruja/commit/9321033f3fd5a1f674e49db95546e53f124c8c3c))
* **map, peek:** say what the row's count counts, and how far above a stand-in stands ([#481](https://github.com/sruja-ai/sruja/issues/481)) ([65b2e6a](https://github.com/sruja-ai/sruja/commit/65b2e6a233fccc5cdd2e60002eaec09559f17ca0))
* **map:** give diagram names and inline rename their own row ([#337](https://github.com/sruja-ai/sruja/issues/337)) ([ba52efb](https://github.com/sruja-ai/sruja/commit/ba52efbc230f1b9092f63faae399b97bff702a10))
* **mcp:** report the CLI package version at initialization ([#357](https://github.com/sruja-ai/sruja/issues/357)) ([25f54b9](https://github.com/sruja-ai/sruja/commit/25f54b94e9a37bed0f34f0a212b456fc7984469a))
* **model:** refuse a file with too many block types instead of dropping some ([#557](https://github.com/sruja-ai/sruja/issues/557)) ([cda3203](https://github.com/sruja-ai/sruja/commit/cda3203ce46b317270d1740b0d8859c020ba3590))
* **model:** reject custom block types beyond the file limit ([#542](https://github.com/sruja-ai/sruja/issues/542)) ([e90b494](https://github.com/sruja-ai/sruja/commit/e90b494485aa58dd708a66e4da34aa3188804f4e))
* **more:** bring a row focused by keyboard wholly into view in Firefox ([#589](https://github.com/sruja-ai/sruja/issues/589)) ([7b82d37](https://github.com/sruja-ai/sruja/commit/7b82d3776f3c38e056ce19cc6f5396449468c62d))
* **more:** fade the edges of the More sheet while rows continue ([#581](https://github.com/sruja-ai/sruja/issues/581)) ([fb489b1](https://github.com/sruja-ai/sruja/commit/fb489b1375e7797112fe7eade2e0116b5d048d38))
* **more:** leave the drawing's rows out of the sheet under the overview ([#477](https://github.com/sruja-ai/sruja/issues/477)) ([8a98f8a](https://github.com/sruja-ai/sruja/commit/8a98f8a0a505c576864b3a7395ce26d70bc58148))
* **overview:** give the loading line and the context boxes room ([#496](https://github.com/sruja-ai/sruja/issues/496)) ([1eb6127](https://github.com/sruja-ai/sruja/commit/1eb61272ce551cc8b5ca9b5582eac9ca66aae04a))
* **overview:** keep context labels at full size during resize ([#519](https://github.com/sruja-ai/sruja/issues/519)) ([c368c7b](https://github.com/sruja-ai/sruja/commit/c368c7b6b4faf3d15dc966800b5db0fb97dd786c))
* **overview:** keep phone tabs on one row and offer the description edit there ([#491](https://github.com/sruja-ai/sruja/issues/491)) ([3590c8d](https://github.com/sruja-ai/sruja/commit/3590c8d8b9693f745d147af252deef6b25f120b3))
* **overview:** make the page a main landmark and name participants as drawn ([#486](https://github.com/sruja-ai/sruja/issues/486)) ([fb66a72](https://github.com/sruja-ai/sruja/commit/fb66a727c1d1b83b90c783867e26259ad03bd477)), closes [#464](https://github.com/sruja-ai/sruja/issues/464)
* **overview:** play scenarios from the journeys list ([#475](https://github.com/sruja-ai/sruja/issues/475)) ([5f5d6e5](https://github.com/sruja-ai/sruja/commit/5f5d6e5e20a5b173ab28042058bd7b5168d0d8f5))
* **overview:** say how fresh the reading is, and pin the journeys subtitle ([#564](https://github.com/sruja-ai/sruja/issues/564)) ([891b766](https://github.com/sruja-ai/sruja/commit/891b766024100d31ce6e82192a8c6e8447d16709))
* **panels:** give the focus to the field after Reset or Clear ([#495](https://github.com/sruja-ai/sruja/issues/495)) ([17ef596](https://github.com/sruja-ai/sruja/commit/17ef596a47c2a229c81a4672cc8961eab95fefa6))
* **panels:** show a message when a lazy part cannot be loaded ([#663](https://github.com/sruja-ai/sruja/issues/663)) ([e0a61b4](https://github.com/sruja-ai/sruja/commit/e0a61b4b9a9f1b2bdb31120985b7be8b0da993e5))
* **panels:** show each block once in the icon rail and name the Next group ([#493](https://github.com/sruja-ai/sruja/issues/493)) ([bb50eb1](https://github.com/sruja-ai/sruja/commit/bb50eb1b6b3ea60b85a7c9bc2a4363b4812c0c13)), closes [#469](https://github.com/sruja-ai/sruja/issues/469)
* **panels:** widen the diagram name and raise the connection label ([#492](https://github.com/sruja-ai/sruja/issues/492)) ([065bd3c](https://github.com/sruja-ai/sruja/commit/065bd3c0f57865c5d21ec2b6fb6abe89cf49af0e))
* **phone:** frame the whole drawing on first open and name the bar's actions ([#441](https://github.com/sruja-ai/sruja/issues/441)) ([a8650ed](https://github.com/sruja-ai/sruja/commit/a8650ed42666cbd496941f2dfc01554ff2d7f9ce))
* **phone:** keep Share reachable in the More sheet and key its sections uniquely ([#447](https://github.com/sruja-ai/sruja/issues/447)) ([b4865d7](https://github.com/sruja-ai/sruja/commit/b4865d7eab622385e25be38724ed67b8190e5a29))
* **playback:** keep controls and active blocks visible on landscape phones ([#539](https://github.com/sruja-ai/sruja/issues/539)) ([ee9627c](https://github.com/sruja-ai/sruja/commit/ee9627c5c7e36d6d37baa4a2c2760dc8ab2fae25))
* **policy:** distinguish missing evidence and reject ambiguous imports ([#367](https://github.com/sruja-ai/sruja/issues/367)) ([8e979f0](https://github.com/sruja-ai/sruja/commit/8e979f0bdd2a46a42675013c35e9eccb9daa6277))
* **policy:** show the latest import outcome and keep retry focus ([#386](https://github.com/sruja-ai/sruja/issues/386)) ([fb790d9](https://github.com/sruja-ai/sruja/commit/fb790d99adbe90e505b061e84ea14910220ff1ec))
* **policy:** stop an import that is still reading when its dialog is dismissed ([#452](https://github.com/sruja-ai/sruja/issues/452)) ([288d5ec](https://github.com/sruja-ai/sruja/commit/288d5ec96e624dbde6ce6f8c35c76e624364f507))
* **presentation:** preserve the current step when opening a child diagram ([#333](https://github.com/sruja-ai/sruja/issues/333)) ([e1732e9](https://github.com/sruja-ai/sruja/commit/e1732e9c2d7d8f6577a06ca3bf6f960f418373a2))
* **present:** fit the step again when the canvas changes size under a talk ([#476](https://github.com/sruja-ai/sruja/issues/476)) ([369217c](https://github.com/sruja-ai/sruja/commit/369217cc0a1ef21626c8d2f50cb63c467664caa4))
* **present:** keep the marks on one row and follow a step on a phone ([#425](https://github.com/sruja-ai/sruja/issues/425)) ([8502212](https://github.com/sruja-ai/sruja/commit/850221283344d5c06fa6116455ef43fff605ac01))
* **present:** read the zoom only once the camera has landed ([#456](https://github.com/sruja-ai/sruja/issues/456)) ([8403c2f](https://github.com/sruja-ai/sruja/commit/8403c2f4ecf17fb15ecf8b0c2c2c0948e627785f))
* **properties:** name Reset and Clear for their field, and keep Back to review at the top ([#480](https://github.com/sruja-ai/sruja/issues/480)) ([3e66455](https://github.com/sruja-ai/sruja/commit/3e66455a92cf56221d41d50cfa1fb589ca14d3b9))
* **review,overview:** say Save answer, name the starter pack, and count blocks inside ([#555](https://github.com/sruja-ai/sruja/issues/555)) ([fe0cadb](https://github.com/sruja-ai/sruja/commit/fe0cadb44b14a4242b9b7c7afe2f53bfddf3382f))
* **review:** dim unrelated canvas items after a review jump ([#523](https://github.com/sruja-ai/sruja/issues/523)) ([1db5633](https://github.com/sruja-ai/sruja/commit/1db563361941c029e870843a9081a99c66414895))
* **review:** keep card actions on show at rest, open the ways from the why, and put a phone's press on the canvas ([#454](https://github.com/sruja-ai/sruja/issues/454)) ([ab593c3](https://github.com/sruja-ai/sruja/commit/ab593c3553ee1c1c151daf43d8228da587e8228b))
* **review:** make overflowing block names keyboard accessible ([#335](https://github.com/sruja-ai/sruja/issues/335)) ([a651611](https://github.com/sruja-ai/sruja/commit/a651611ec168c8fb1896292016ce237951d613c6))
* **review:** report a changed block type and a moved connection when versions are compared ([#639](https://github.com/sruja-ai/sruja/issues/639)) ([853a9f4](https://github.com/sruja-ai/sruja/commit/853a9f425fdf5cbf26e788deef032b7e144625b2))
* **review:** report removed owners and enlarge mobile review controls ([#365](https://github.com/sruja-ai/sruja/issues/365)) ([73f057d](https://github.com/sruja-ai/sruja/commit/73f057d7619eb22630e75517c038bab1b57627f2))
* **review:** save an answer typed on a touch screen in Firefox ([#529](https://github.com/sruja-ai/sruja/issues/529)) ([83d7f61](https://github.com/sruja-ai/sruja/commit/83d7f6117021d28b15d12a10b6259f021da53b22)), closes [#517](https://github.com/sruja-ai/sruja/issues/517)
* **review:** say on each card whether the finding blocks CI, and count the blockers ([#450](https://github.com/sruja-ai/sruja/issues/450)) ([67990a2](https://github.com/sruja-ai/sruja/commit/67990a2efa560e7ec20501cc8ab2733fabfe1974)), closes [#449](https://github.com/sruja-ai/sruja/issues/449)
* **review:** say what became of a cleared question on the way back ([#512](https://github.com/sruja-ai/sruja/issues/512)) ([49c9afb](https://github.com/sruja-ai/sruja/commit/49c9afb40499eacedc4d1dda681befea90cc51a0))
* **review:** show an answered card's date in the reader's language ([#500](https://github.com/sruja-ai/sruja/issues/500)) ([0220d6f](https://github.com/sruja-ai/sruja/commit/0220d6fd37f02ecf5615b303159418d95ad9f661))
* **review:** show the selected block beside the target property ([#328](https://github.com/sruja-ai/sruja/issues/328)) ([7bd8093](https://github.com/sruja-ai/sruja/commit/7bd809326aa610ad8275a0831b9ef6d4346ee533))
* **share:** keep the conflict when the latest version cannot be opened ([#637](https://github.com/sruja-ai/sruja/issues/637)) ([7dced7b](https://github.com/sruja-ai/sruja/commit/7dced7b8fbf3ce4acb98a06c67a916ce1abfec46))
* **share:** move a link's versions, watchers and channels to its new expiry on publish ([#658](https://github.com/sruja-ai/sruja/issues/658)) ([5a6e8ed](https://github.com/sruja-ai/sruja/commit/5a6e8ed41a7763abb72ff69a181c7209342d0f67))
* **share:** publish and stop only the diagram the sheet was opened for ([#633](https://github.com/sruja-ai/sruja/issues/633)) ([2dc3c5c](https://github.com/sruja-ai/sruja/commit/2dc3c5c64f76fd5420dcdd8ba1c726b56d75079d))
* **share:** tighten webhook posts, the channel test and watcher records ([#659](https://github.com/sruja-ai/sruja/issues/659)) ([35f8f21](https://github.com/sruja-ai/sruja/commit/35f8f2145dc7ec1f9e4935e88a32c1df19205e11))
* **sharing:** provision Firebase session access for the runtime ([#434](https://github.com/sruja-ai/sruja/issues/434)) ([#435](https://github.com/sruja-ai/sruja/issues/435)) ([180e8bf](https://github.com/sruja-ai/sruja/commit/180e8bf94935c68f3c3d5796f1fe1cb57d899a38))
* **smoke:** seed the 300-block perf run with a current saved system ([499760c](https://github.com/sruja-ai/sruja/commit/499760cb63bd911b90e5067db802c11618ba990d))
* **standalone:** say a team link cannot open where this build has no sign-in ([ae5caed](https://github.com/sruja-ai/sruja/commit/ae5caed7b3bfcfaf10e0455028e4f5c38f28cdb8))
* **startup:** keep saved diagrams when a file of the app does not load ([#660](https://github.com/sruja-ai/sruja/issues/660)) ([b116c91](https://github.com/sruja-ai/sruja/commit/b116c91fbbd5015fab3bc8ffde9f3e1e90eb58af))
* **ui:** balance the Library head, nest child diagrams, and quiet the waiting sign-in ([#552](https://github.com/sruja-ai/sruja/issues/552)) ([bbae8d5](https://github.com/sruja-ai/sruja/commit/bbae8d556f23da3825cc898fbf25838479dfe59f))
* **ui:** improve editor navigation and guard view-only blocks ([#669](https://github.com/sruja-ai/sruja/issues/669)) ([d00af6a](https://github.com/sruja-ai/sruja/commit/d00af6a3c4e01abce9b7b138f6f2b04873747248))
* **ui:** preserve field values and polish editor controls ([#666](https://github.com/sruja-ai/sruja/issues/666)) ([5712504](https://github.com/sruja-ai/sruja/commit/571250466a25f3fca61bac5afe168f1536b70dc1))
* **ui:** use a dark surface for success and info toasts in dark mode ([#506](https://github.com/sruja-ai/sruja/issues/506)) ([7607e94](https://github.com/sruja-ai/sruja/commit/7607e943758cf92ea68b14b1a284ba8571eb8924))


### Performance Improvements

* **app:** fetch menu sheets after the first load ([#573](https://github.com/sruja-ai/sruja/issues/573)) ([b265011](https://github.com/sruja-ai/sruja/commit/b2650110c64890f1a0e65c606366636cf81c5d86))
* **app:** load the diagram schema only when a diagram is checked ([#612](https://github.com/sruja-ai/sruja/issues/612)) ([0fa3d55](https://github.com/sruja-ai/sruja/commit/0fa3d55e286dc56910baa61f05226ac56896697e))
* **startup:** fetch the readers of deployment files when a file is chosen ([#635](https://github.com/sruja-ai/sruja/issues/635)) ([74594da](https://github.com/sruja-ai/sruja/commit/74594dac72402aeeaa222321d7b53182e2470b22))

## [0.10.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.9.0...sruja-v0.10.0) (2026-12-24)


### Features

* **blocks:** add, update and save block libraries in the browser ([#591](https://github.com/sruja-ai/sruja/issues/591)) ([e4ec995](https://github.com/sruja-ai/sruja/commit/e4ec995c2ff1df493f9e7a56c3b501a437f1dcf5))
* **blocks:** choose the shape of a custom block type ([#640](https://github.com/sruja-ai/sruja/issues/640)) ([1e5dd1d](https://github.com/sruja-ai/sruja/commit/1e5dd1d062728cf3b5815dedd57b0809c2e2a21a))
* **blocks:** offer a General kind for concepts no built-in type describes ([#642](https://github.com/sruja-ai/sruja/issues/642)) ([d64f658](https://github.com/sruja-ai/sruja/commit/d64f658b60054b03eedeec5e6b52bfe42ee25d0c))
* **brand:** restore Sruja wordmark and add social preview meta tags ([#543](https://github.com/sruja-ai/sruja/issues/543)) ([06820f4](https://github.com/sruja-ai/sruja/commit/06820f400f4676f78cc280d80bfc445fdc8528ee))
* **canvas:** describe each sample and drop New system on a blank system ([#485](https://github.com/sruja-ai/sruja/issues/485)) ([3a4dbe8](https://github.com/sruja-ai/sruja/commit/3a4dbe857f3cb522f082f24794d8e171b56cb7d1)), closes [#470](https://github.com/sruja-ai/sruja/issues/470)
* **canvas:** draw a custom block type in the shape its diagram names ([#634](https://github.com/sruja-ai/sruja/issues/634)) ([0cc62e6](https://github.com/sruja-ai/sruja/commit/0cc62e66db2cb97ed422d9ba3d45e58eb7186ac6))
* **canvas:** start a connection from the selected block with Shift+L ([#540](https://github.com/sruja-ai/sruja/issues/540)) ([3516e87](https://github.com/sruja-ai/sruja/commit/3516e87ace106480566c643ecce107d71e836962))
* **cli:** check a versioned block library and preview adding it ([#575](https://github.com/sruja-ai/sruja/issues/575)) ([f290118](https://github.com/sruja-ai/sruja/commit/f29011814b05d00b4843023858ab2cc22c23346f))
* **cli:** compare a resource inventory with a diagram ([#600](https://github.com/sruja-ai/sruja/issues/600)) ([194672c](https://github.com/sruja-ai/sruja/commit/194672ce33bdc0150d5be031b09c0d436558c885))
* **clipboard:** bring custom block types along when blocks are pasted into another diagram ([#641](https://github.com/sruja-ai/sruja/issues/641)) ([13ab0f5](https://github.com/sruja-ai/sruja/commit/13ab0f59b6c8babff26cc3b9ad4f25adcfb179dc))
* **compare:** compare a resource inventory in the browser ([#616](https://github.com/sruja-ai/sruja/issues/616)) ([d3f2435](https://github.com/sruja-ai/sruja/commit/d3f24355e113e16a48725b8c669588acfd73d15e))
* **compare:** list the blocks and connections that differ between two designs ([#536](https://github.com/sruja-ai/sruja/issues/536)) ([e8bf787](https://github.com/sruja-ai/sruja/commit/e8bf7876e3bc5ecc13aef30599ac822be4223be5))
* **compare:** show the differences between two designs on the diagram ([#550](https://github.com/sruja-ai/sruja/issues/550)) ([7616043](https://github.com/sruja-ai/sruja/commit/761604348897d2d31c8876611afb5c52185919d2))
* **context:** explore system diagrams, journeys and dependencies from CLI and MCP ([#325](https://github.com/sruja-ai/sruja/issues/325)) ([23de1ff](https://github.com/sruja-ai/sruja/commit/23de1ff64b1e7a25498e95083e05c3cf7160d90f))
* **context:** trace component URLs and downstream connections through MCP ([#336](https://github.com/sruja-ai/sruja/issues/336)) ([35f7567](https://github.com/sruja-ai/sruja/commit/35f7567033fdc4e104e4a5f91689ec7439c05d13))
* **help:** find the guides from the Help sheet ([#624](https://github.com/sruja-ai/sruja/issues/624)) ([d7fd296](https://github.com/sruja-ai/sruja/commit/d7fd2965717bb7c608ea04db036991eb6521b036))
* **library:** find and open a listed system from the Workspace ([#606](https://github.com/sruja-ai/sruja/issues/606)) ([1a03da5](https://github.com/sruja-ai/sruja/commit/1a03da5993ab4349a1092772ffdeba3741207f74))
* **library:** list the systems that need attention, and why ([#629](https://github.com/sruja-ai/sruja/issues/629)) ([b7d0894](https://github.com/sruja-ai/sruja/commit/b7d08943cd62ede58ce6f052edb32d06a3be2f1b))
* **links:** attach links to a flow ([#570](https://github.com/sruja-ai/sruja/issues/570)) ([0a943b1](https://github.com/sruja-ai/sruja/commit/0a943b1e20e184b132d53807f01407329e1af57e)), closes [#569](https://github.com/sruja-ai/sruja/issues/569)
* **links:** show everything a link touches and what depends on it ([#583](https://github.com/sruja-ai/sruja/issues/583)) ([140d4b9](https://github.com/sruja-ai/sruja/commit/140d4b9c6715e21e01d4a751675287a88bc476f3))
* **links:** show where else a link is used in the diagram ([#559](https://github.com/sruja-ai/sruja/issues/559)) ([0d0c61f](https://github.com/sruja-ai/sruja/commit/0d0c61f9e5b5216d0973b4b5ffd08b95cceeb2db))
* **onboarding:** offer a walkthrough of a first review ([#453](https://github.com/sruja-ai/sruja/issues/453)) ([fc2f68a](https://github.com/sruja-ai/sruja/commit/fc2f68ac9eb4190dfa0229be98cacd04ed4b5b0f))
* **policies:** say where a policy check comes from and who owns it ([#625](https://github.com/sruja-ai/sruja/issues/625)) ([b5793e4](https://github.com/sruja-ai/sruja/commit/b5793e45875523fedddebff439c9bc4018aa7018))
* **policies:** write and change review policies in the browser ([#597](https://github.com/sruja-ai/sruja/issues/597)) ([a1a133f](https://github.com/sruja-ai/sruja/commit/a1a133f110fc8f9ddebe513e772cf649284e9a97))
* **properties:** attach links to outside records to blocks, connections and diagrams ([#530](https://github.com/sruja-ai/sruja/issues/530)) ([6e53dc0](https://github.com/sruja-ai/sruja/commit/6e53dc0f2f1956231ba08edec58f2b3b585b9f5b))
* **resources:** keep confirmed resource matches in the diagram ([#607](https://github.com/sruja-ai/sruja/issues/607)) ([4994054](https://github.com/sruja-ai/sruja/commit/4994054ed8979442d951efdc2b25aca759afc833))
* **review:** add, update and remove a team policy in the diagram's review ([#594](https://github.com/sruja-ai/sruja/issues/594)) ([5ac7aab](https://github.com/sruja-ai/sruja/commit/5ac7aab0396d8cf25cbda4ab47861931f1512ba1))
* **review:** keep a team's review rules with the diagram ([#587](https://github.com/sruja-ai/sruja/issues/587)) ([0593672](https://github.com/sruja-ai/sruja/commit/059367261116d607da49751fc4f945d9dfeda57d))
* **review:** separate deployment assumptions from conceptual design questions ([#533](https://github.com/sruja-ai/sruja/issues/533)) ([c1e73a8](https://github.com/sruja-ai/sruja/commit/c1e73a837e4468f70b81ae3270ca20a6163fa2d7))
* **rules:** declare the kind of every core rule explicitly ([#419](https://github.com/sruja-ai/sruja/issues/419)) ([61c67bc](https://github.com/sruja-ai/sruja/commit/61c67bc9b410e524f730abb553fe2b45f64ac889))
* **share:** add a searchable Workspace directory of team links ([#585](https://github.com/sruja-ai/sruja/issues/585)) ([5a1895a](https://github.com/sruja-ai/sruja/commit/5a1895a76e3fb1a809afd3b1e21fe2f70a1fba7f))
* **share:** choose who can open a team link ([#619](https://github.com/sruja-ai/sruja/issues/619)) ([d88392c](https://github.com/sruja-ai/sruja/commit/d88392c87e27e7a9be96fd4075cd3da625ef8394))
* **share:** keep a team link to named readers ([#609](https://github.com/sruja-ai/sruja/issues/609)) ([2a3b91a](https://github.com/sruja-ai/sruja/commit/2a3b91a0573b0e10de8e0711a3ea8f10b6e3d344))
* **share:** keep feedback threads with a team link ([#615](https://github.com/sruja-ai/sruja/issues/615)) ([d6b4d65](https://github.com/sruja-ai/sruja/commit/d6b4d652b4f511a67be40b417136cd992aed25db))
* **share:** let an owner add publishers and hand a team link over ([#596](https://github.com/sruja-ai/sruja/issues/596)) ([204d32f](https://github.com/sruja-ai/sruja/commit/204d32ff3548b72e9dc9da1ec1948757b64f6b56))
* **share:** let an owner list a team link in the Workspace directory ([#598](https://github.com/sruja-ai/sruja/issues/598)) ([8aa4eb0](https://github.com/sruja-ai/sruja/commit/8aa4eb039cb4e2dc11a8907648c10601054deb88))
* **share:** show and change who may publish to a team link ([#613](https://github.com/sruja-ai/sruja/issues/613)) ([74abc18](https://github.com/sruja-ai/sruja/commit/74abc184f8d46f053edd27b46414e5597f90d222))
* **skills:** add portable Sruja skill and MCP capability helper ([#514](https://github.com/sruja-ai/sruja/issues/514)) ([c338a1b](https://github.com/sruja-ai/sruja/commit/c338a1b953dc739c5655d53cb211c06c2071528c))
* **standalone:** package the editor as a versioned offline bundle ([#424](https://github.com/sruja-ai/sruja/issues/424)) ([2dfba1c](https://github.com/sruja-ai/sruja/commit/2dfba1cae655496508da8bc0e600187b7affe4b8))
* **systems:** name an untitled system after its main diagram ([#546](https://github.com/sruja-ai/sruja/issues/546)) ([90ca96a](https://github.com/sruja-ai/sruja/commit/90ca96a476a0ef61cb560d2bc3f799d6b2de8122)), closes [#545](https://github.com/sruja-ai/sruja/issues/545)
* **timeline:** add Architecture timeline dialog and More menu entry ([#556](https://github.com/sruja-ai/sruja/issues/556)) ([06f92d1](https://github.com/sruja-ai/sruja/commit/06f92d1c2fdf59ecdcf8c212c2a583b9c7bfa90f))
* **timeline:** add revision timeline and diff data layer ([#551](https://github.com/sruja-ai/sruja/issues/551)) ([e51a93a](https://github.com/sruja-ai/sruja/commit/e51a93a1b819ce3083c2ada1d7898c4e8c881d1e))
* **tooling:** explain reservations and flag potential stale claims ([#439](https://github.com/sruja-ai/sruja/issues/439)) ([ce3c720](https://github.com/sruja-ai/sruja/commit/ce3c7207e7d216305a6ef53ad8f86f4531410bf0))
* **tooling:** prioritize product tasks over routine maintenance ([#460](https://github.com/sruja-ai/sruja/issues/460)) ([ebcd417](https://github.com/sruja-ai/sruja/commit/ebcd417b603124c2a85445e3afc87d3c89ddd63a))
* **tooling:** shortlist ready tasks and read one issue at a time ([#414](https://github.com/sruja-ai/sruja/issues/414)) ([afb94ea](https://github.com/sruja-ai/sruja/commit/afb94ea6d27c80c1afac98207792657100c07af3))


### Bug Fixes

* **a11y:** raise team group contrast, wire palette tabs, and name compact switcher ([#526](https://github.com/sruja-ai/sruja/issues/526)) ([fec61be](https://github.com/sruja-ai/sruja/commit/fec61be88f3f3fc3d8c49698252b82f8316dc6a2))
* **blocks:** keep the actions and Shape on show in the form of a block type ([#648](https://github.com/sruja-ai/sruja/issues/648)) ([#668](https://github.com/sruja-ai/sruja/issues/668)) ([da0902f](https://github.com/sruja-ai/sruja/commit/da0902f6da29767ce9bda10b981bca049941aeff))
* **build:** keep the Firestore library out of the page's type check ([#604](https://github.com/sruja-ai/sruja/issues/604)) ([718197f](https://github.com/sruja-ai/sruja/commit/718197f89770c114f2e3472791fb2eef78c01ad6))
* **canvas:** distinguish default service settings from verified deployment facts ([#527](https://github.com/sruja-ai/sruja/issues/527)) ([f506837](https://github.com/sruja-ai/sruja/commit/f50683769d0027ffe0069e19f61058675d151db1))
* **canvas:** fit wide diagrams below the manual zoom limit ([#334](https://github.com/sruja-ai/sruja/issues/334)) ([8007c76](https://github.com/sruja-ai/sruja/commit/8007c767c503f89ef05d6a7674e5047542e4b6a7))
* **canvas:** group zoom readout with canvas zoom controls ([#525](https://github.com/sruja-ai/sruja/issues/525)) ([10e4905](https://github.com/sruja-ai/sruja/commit/10e490543db5d4452d09142c12cf0c5471a91b8a))
* **canvas:** hang the drill-down mark on the block's bottom edge and keep marks off zoomed-out blocks ([#444](https://github.com/sruja-ai/sruja/issues/444)) ([8db3cea](https://github.com/sruja-ai/sruja/commit/8db3cea79c2787b5c804787d81674dae3aa3363a))
* **canvas:** preserve metadata when pasting blocks ([#535](https://github.com/sruja-ai/sruja/issues/535)) ([9c0bfa3](https://github.com/sruja-ai/sruja/commit/9c0bfa37ccca102fa3b9982f1e42cbbbb017f65d))
* **canvas:** put a badge's question list away when a tap opens Review over it ([#488](https://github.com/sruja-ai/sruja/issues/488)) ([0ca55a7](https://github.com/sruja-ai/sruja/commit/0ca55a776aa297bca4efc4f56cb4125e3836ebda)), closes [#440](https://github.com/sruja-ai/sruja/issues/440)
* **canvas:** route a connection round a block it does not join ([#652](https://github.com/sruja-ai/sruja/issues/652)) ([bb0fabb](https://github.com/sruja-ai/sruja/commit/bb0fabb22afd3667e260fcb9ddcccd1ac2a55c18))
* **canvas:** say one open question, and how many levels above a stand-in stands ([#479](https://github.com/sruja-ai/sruja/issues/479)) ([3c33417](https://github.com/sruja-ai/sruja/commit/3c33417c0756b2c7ce9216adf8d1987f18f9439b))
* **canvas:** seed the quick-add from a held way key and end its hold ([#457](https://github.com/sruja-ai/sruja/issues/457)) ([7e8834f](https://github.com/sruja-ai/sruja/commit/7e8834fdcfbc8bb7a1dfe8aa2e736003483760f5)), closes [#330](https://github.com/sruja-ai/sruja/issues/330)
* **ci:** make the coverage gate fail without shell errexit ([#426](https://github.com/sruja-ai/sruja/issues/426)) ([aa6c697](https://github.com/sruja-ai/sruja/commit/aa6c697cc6df648095057a8bb7bd8fb63e7f7f98))
* **custom-blocks:** change a defined block type in place ([#586](https://github.com/sruja-ai/sruja/issues/586)) ([cb3ad03](https://github.com/sruja-ai/sruja/commit/cb3ad03506e0e3b8e5f0b1012e3db11a8851ad25))
* **dialog:** keep the focus in a dialog when the control that had it goes away ([#631](https://github.com/sruja-ai/sruja/issues/631)) ([b58dafa](https://github.com/sruja-ai/sruja/commit/b58dafa48eeda4f7841745df71d654cdff575357))
* **dossier:** call a block by its type's label, never its key ([#478](https://github.com/sruja-ai/sruja/issues/478)) ([2d2b151](https://github.com/sruja-ai/sruja/commit/2d2b151e483e6b3c1977ada487b37c1dad9e41a3))
* **examples:** let an example take the place of a first visit's blank system ([#490](https://github.com/sruja-ai/sruja/issues/490)) ([6d9efa9](https://github.com/sruja-ai/sruja/commit/6d9efa9f676d881a5d5d104d6306133f399fe0af))
* **header:** keep the Diagram bar on one row and name the system once ([#498](https://github.com/sruja-ai/sruja/issues/498)) ([bd92a24](https://github.com/sruja-ai/sruja/commit/bd92a24a3242c0f9ae90f66ca8b101a340594285))
* **header:** keep the keyboard focus in the dialogs the system switcher opens ([#504](https://github.com/sruja-ai/sruja/issues/504)) ([59ac066](https://github.com/sruja-ai/sruja/commit/59ac066a9d58298ff3c4f1182219ca35b02f226f))
* **import:** preserve YAML keys after tab indentation ([#343](https://github.com/sruja-ai/sruja/issues/343)) ([7ec1081](https://github.com/sruja-ai/sruja/commit/7ec10819d0264a1d469c73be4136e9b868c5e07d))
* **legend:** anchor the key to its trigger, keep the view still, and put it away with Escape or a reload ([#413](https://github.com/sruja-ai/sruja/issues/413)) ([16722d1](https://github.com/sruja-ai/sruja/commit/16722d12eda7dd136b7ef9611efd215b908e7c98))
* **library:** keep Library open and focus row Actions on Enter rename ([#516](https://github.com/sruja-ai/sruja/issues/516)) ([4f15723](https://github.com/sruja-ai/sruja/commit/4f157234c9d048c68478c25630b1c20fce698b73))
* **links:** shorten long URL tooltips and add scroll cues for place lists ([#568](https://github.com/sruja-ai/sruja/issues/568)) ([9321033](https://github.com/sruja-ai/sruja/commit/9321033f3fd5a1f674e49db95546e53f124c8c3c))
* **map, peek:** say what the row's count counts, and how far above a stand-in stands ([#481](https://github.com/sruja-ai/sruja/issues/481)) ([65b2e6a](https://github.com/sruja-ai/sruja/commit/65b2e6a233fccc5cdd2e60002eaec09559f17ca0))
* **map:** give diagram names and inline rename their own row ([#337](https://github.com/sruja-ai/sruja/issues/337)) ([ba52efb](https://github.com/sruja-ai/sruja/commit/ba52efbc230f1b9092f63faae399b97bff702a10))
* **mcp:** report the CLI package version at initialization ([#357](https://github.com/sruja-ai/sruja/issues/357)) ([25f54b9](https://github.com/sruja-ai/sruja/commit/25f54b94e9a37bed0f34f0a212b456fc7984469a))
* **model:** refuse a file with too many block types instead of dropping some ([#557](https://github.com/sruja-ai/sruja/issues/557)) ([cda3203](https://github.com/sruja-ai/sruja/commit/cda3203ce46b317270d1740b0d8859c020ba3590))
* **model:** reject custom block types beyond the file limit ([#542](https://github.com/sruja-ai/sruja/issues/542)) ([e90b494](https://github.com/sruja-ai/sruja/commit/e90b494485aa58dd708a66e4da34aa3188804f4e))
* **more:** bring a row focused by keyboard wholly into view in Firefox ([#589](https://github.com/sruja-ai/sruja/issues/589)) ([7b82d37](https://github.com/sruja-ai/sruja/commit/7b82d3776f3c38e056ce19cc6f5396449468c62d))
* **more:** fade the edges of the More sheet while rows continue ([#581](https://github.com/sruja-ai/sruja/issues/581)) ([fb489b1](https://github.com/sruja-ai/sruja/commit/fb489b1375e7797112fe7eade2e0116b5d048d38))
* **more:** leave the drawing's rows out of the sheet under the overview ([#477](https://github.com/sruja-ai/sruja/issues/477)) ([8a98f8a](https://github.com/sruja-ai/sruja/commit/8a98f8a0a505c576864b3a7395ce26d70bc58148))
* **overview:** give the loading line and the context boxes room ([#496](https://github.com/sruja-ai/sruja/issues/496)) ([1eb6127](https://github.com/sruja-ai/sruja/commit/1eb61272ce551cc8b5ca9b5582eac9ca66aae04a))
* **overview:** keep context labels at full size during resize ([#519](https://github.com/sruja-ai/sruja/issues/519)) ([c368c7b](https://github.com/sruja-ai/sruja/commit/c368c7b6b4faf3d15dc966800b5db0fb97dd786c))
* **overview:** keep phone tabs on one row and offer the description edit there ([#491](https://github.com/sruja-ai/sruja/issues/491)) ([3590c8d](https://github.com/sruja-ai/sruja/commit/3590c8d8b9693f745d147af252deef6b25f120b3))
* **overview:** make the page a main landmark and name participants as drawn ([#486](https://github.com/sruja-ai/sruja/issues/486)) ([fb66a72](https://github.com/sruja-ai/sruja/commit/fb66a727c1d1b83b90c783867e26259ad03bd477)), closes [#464](https://github.com/sruja-ai/sruja/issues/464)
* **overview:** play scenarios from the journeys list ([#475](https://github.com/sruja-ai/sruja/issues/475)) ([5f5d6e5](https://github.com/sruja-ai/sruja/commit/5f5d6e5e20a5b173ab28042058bd7b5168d0d8f5))
* **overview:** say how fresh the reading is, and pin the journeys subtitle ([#564](https://github.com/sruja-ai/sruja/issues/564)) ([891b766](https://github.com/sruja-ai/sruja/commit/891b766024100d31ce6e82192a8c6e8447d16709))
* **panels:** give the focus to the field after Reset or Clear ([#495](https://github.com/sruja-ai/sruja/issues/495)) ([17ef596](https://github.com/sruja-ai/sruja/commit/17ef596a47c2a229c81a4672cc8961eab95fefa6))
* **panels:** show a message when a lazy part cannot be loaded ([#663](https://github.com/sruja-ai/sruja/issues/663)) ([e0a61b4](https://github.com/sruja-ai/sruja/commit/e0a61b4b9a9f1b2bdb31120985b7be8b0da993e5))
* **panels:** show each block once in the icon rail and name the Next group ([#493](https://github.com/sruja-ai/sruja/issues/493)) ([bb50eb1](https://github.com/sruja-ai/sruja/commit/bb50eb1b6b3ea60b85a7c9bc2a4363b4812c0c13)), closes [#469](https://github.com/sruja-ai/sruja/issues/469)
* **panels:** widen the diagram name and raise the connection label ([#492](https://github.com/sruja-ai/sruja/issues/492)) ([065bd3c](https://github.com/sruja-ai/sruja/commit/065bd3c0f57865c5d21ec2b6fb6abe89cf49af0e))
* **phone:** frame the whole drawing on first open and name the bar's actions ([#441](https://github.com/sruja-ai/sruja/issues/441)) ([a8650ed](https://github.com/sruja-ai/sruja/commit/a8650ed42666cbd496941f2dfc01554ff2d7f9ce))
* **phone:** keep Share reachable in the More sheet and key its sections uniquely ([#447](https://github.com/sruja-ai/sruja/issues/447)) ([b4865d7](https://github.com/sruja-ai/sruja/commit/b4865d7eab622385e25be38724ed67b8190e5a29))
* **playback:** keep controls and active blocks visible on landscape phones ([#539](https://github.com/sruja-ai/sruja/issues/539)) ([ee9627c](https://github.com/sruja-ai/sruja/commit/ee9627c5c7e36d6d37baa4a2c2760dc8ab2fae25))
* **policy:** distinguish missing evidence and reject ambiguous imports ([#367](https://github.com/sruja-ai/sruja/issues/367)) ([8e979f0](https://github.com/sruja-ai/sruja/commit/8e979f0bdd2a46a42675013c35e9eccb9daa6277))
* **policy:** show the latest import outcome and keep retry focus ([#386](https://github.com/sruja-ai/sruja/issues/386)) ([fb790d9](https://github.com/sruja-ai/sruja/commit/fb790d99adbe90e505b061e84ea14910220ff1ec))
* **policy:** stop an import that is still reading when its dialog is dismissed ([#452](https://github.com/sruja-ai/sruja/issues/452)) ([288d5ec](https://github.com/sruja-ai/sruja/commit/288d5ec96e624dbde6ce6f8c35c76e624364f507))
* **presentation:** preserve the current step when opening a child diagram ([#333](https://github.com/sruja-ai/sruja/issues/333)) ([e1732e9](https://github.com/sruja-ai/sruja/commit/e1732e9c2d7d8f6577a06ca3bf6f960f418373a2))
* **present:** fit the step again when the canvas changes size under a talk ([#476](https://github.com/sruja-ai/sruja/issues/476)) ([369217c](https://github.com/sruja-ai/sruja/commit/369217cc0a1ef21626c8d2f50cb63c467664caa4))
* **present:** keep the marks on one row and follow a step on a phone ([#425](https://github.com/sruja-ai/sruja/issues/425)) ([8502212](https://github.com/sruja-ai/sruja/commit/850221283344d5c06fa6116455ef43fff605ac01))
* **present:** read the zoom only once the camera has landed ([#456](https://github.com/sruja-ai/sruja/issues/456)) ([8403c2f](https://github.com/sruja-ai/sruja/commit/8403c2f4ecf17fb15ecf8b0c2c2c0948e627785f))
* **properties:** name Reset and Clear for their field, and keep Back to review at the top ([#480](https://github.com/sruja-ai/sruja/issues/480)) ([3e66455](https://github.com/sruja-ai/sruja/commit/3e66455a92cf56221d41d50cfa1fb589ca14d3b9))
* **review,overview:** say Save answer, name the starter pack, and count blocks inside ([#555](https://github.com/sruja-ai/sruja/issues/555)) ([fe0cadb](https://github.com/sruja-ai/sruja/commit/fe0cadb44b14a4242b9b7c7afe2f53bfddf3382f))
* **review:** dim unrelated canvas items after a review jump ([#523](https://github.com/sruja-ai/sruja/issues/523)) ([1db5633](https://github.com/sruja-ai/sruja/commit/1db563361941c029e870843a9081a99c66414895))
* **review:** keep card actions on show at rest, open the ways from the why, and put a phone's press on the canvas ([#454](https://github.com/sruja-ai/sruja/issues/454)) ([ab593c3](https://github.com/sruja-ai/sruja/commit/ab593c3553ee1c1c151daf43d8228da587e8228b))
* **review:** make overflowing block names keyboard accessible ([#335](https://github.com/sruja-ai/sruja/issues/335)) ([a651611](https://github.com/sruja-ai/sruja/commit/a651611ec168c8fb1896292016ce237951d613c6))
* **review:** report a changed block type and a moved connection when versions are compared ([#639](https://github.com/sruja-ai/sruja/issues/639)) ([853a9f4](https://github.com/sruja-ai/sruja/commit/853a9f425fdf5cbf26e788deef032b7e144625b2))
* **review:** report removed owners and enlarge mobile review controls ([#365](https://github.com/sruja-ai/sruja/issues/365)) ([73f057d](https://github.com/sruja-ai/sruja/commit/73f057d7619eb22630e75517c038bab1b57627f2))
* **review:** save an answer typed on a touch screen in Firefox ([#529](https://github.com/sruja-ai/sruja/issues/529)) ([83d7f61](https://github.com/sruja-ai/sruja/commit/83d7f6117021d28b15d12a10b6259f021da53b22)), closes [#517](https://github.com/sruja-ai/sruja/issues/517)
* **review:** say on each card whether the finding blocks CI, and count the blockers ([#450](https://github.com/sruja-ai/sruja/issues/450)) ([67990a2](https://github.com/sruja-ai/sruja/commit/67990a2efa560e7ec20501cc8ab2733fabfe1974)), closes [#449](https://github.com/sruja-ai/sruja/issues/449)
* **review:** say what became of a cleared question on the way back ([#512](https://github.com/sruja-ai/sruja/issues/512)) ([49c9afb](https://github.com/sruja-ai/sruja/commit/49c9afb40499eacedc4d1dda681befea90cc51a0))
* **review:** show an answered card's date in the reader's language ([#500](https://github.com/sruja-ai/sruja/issues/500)) ([0220d6f](https://github.com/sruja-ai/sruja/commit/0220d6fd37f02ecf5615b303159418d95ad9f661))
* **review:** show the selected block beside the target property ([#328](https://github.com/sruja-ai/sruja/issues/328)) ([7bd8093](https://github.com/sruja-ai/sruja/commit/7bd809326aa610ad8275a0831b9ef6d4346ee533))
* **share:** keep the conflict when the latest version cannot be opened ([#637](https://github.com/sruja-ai/sruja/issues/637)) ([7dced7b](https://github.com/sruja-ai/sruja/commit/7dced7b8fbf3ce4acb98a06c67a916ce1abfec46))
* **share:** move a link's versions, watchers and channels to its new expiry on publish ([#658](https://github.com/sruja-ai/sruja/issues/658)) ([5a6e8ed](https://github.com/sruja-ai/sruja/commit/5a6e8ed41a7763abb72ff69a181c7209342d0f67))
* **share:** publish and stop only the diagram the sheet was opened for ([#633](https://github.com/sruja-ai/sruja/issues/633)) ([2dc3c5c](https://github.com/sruja-ai/sruja/commit/2dc3c5c64f76fd5420dcdd8ba1c726b56d75079d))
* **share:** tighten webhook posts, the channel test and watcher records ([#659](https://github.com/sruja-ai/sruja/issues/659)) ([35f8f21](https://github.com/sruja-ai/sruja/commit/35f8f2145dc7ec1f9e4935e88a32c1df19205e11))
* **sharing:** provision Firebase session access for the runtime ([#434](https://github.com/sruja-ai/sruja/issues/434)) ([#435](https://github.com/sruja-ai/sruja/issues/435)) ([180e8bf](https://github.com/sruja-ai/sruja/commit/180e8bf94935c68f3c3d5796f1fe1cb57d899a38))
* **smoke:** seed the 300-block perf run with a current saved system ([499760c](https://github.com/sruja-ai/sruja/commit/499760cb63bd911b90e5067db802c11618ba990d))
* **standalone:** say a team link cannot open where this build has no sign-in ([ae5caed](https://github.com/sruja-ai/sruja/commit/ae5caed7b3bfcfaf10e0455028e4f5c38f28cdb8))
* **startup:** keep saved diagrams when a file of the app does not load ([#660](https://github.com/sruja-ai/sruja/issues/660)) ([b116c91](https://github.com/sruja-ai/sruja/commit/b116c91fbbd5015fab3bc8ffde9f3e1e90eb58af))
* **ui:** balance the Library head, nest child diagrams, and quiet the waiting sign-in ([#552](https://github.com/sruja-ai/sruja/issues/552)) ([bbae8d5](https://github.com/sruja-ai/sruja/commit/bbae8d556f23da3825cc898fbf25838479dfe59f))
* **ui:** improve editor navigation and guard view-only blocks ([#669](https://github.com/sruja-ai/sruja/issues/669)) ([d00af6a](https://github.com/sruja-ai/sruja/commit/d00af6a3c4e01abce9b7b138f6f2b04873747248))
* **ui:** preserve field values and polish editor controls ([#666](https://github.com/sruja-ai/sruja/issues/666)) ([5712504](https://github.com/sruja-ai/sruja/commit/571250466a25f3fca61bac5afe168f1536b70dc1))
* **ui:** use a dark surface for success and info toasts in dark mode ([#506](https://github.com/sruja-ai/sruja/issues/506)) ([7607e94](https://github.com/sruja-ai/sruja/commit/7607e943758cf92ea68b14b1a284ba8571eb8924))


### Performance Improvements

* **app:** fetch menu sheets after the first load ([#573](https://github.com/sruja-ai/sruja/issues/573)) ([b265011](https://github.com/sruja-ai/sruja/commit/b2650110c64890f1a0e65c606366636cf81c5d86))
* **app:** load the diagram schema only when a diagram is checked ([#612](https://github.com/sruja-ai/sruja/issues/612)) ([0fa3d55](https://github.com/sruja-ai/sruja/commit/0fa3d55e286dc56910baa61f05226ac56896697e))
* **startup:** fetch the readers of deployment files when a file is chosen ([#635](https://github.com/sruja-ai/sruja/issues/635)) ([74594da](https://github.com/sruja-ai/sruja/commit/74594dac72402aeeaa222321d7b53182e2470b22))

## [0.9.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.8.0...sruja-v0.9.0) (2026-12-24)


### Features

* **blocks:** add, update and save block libraries in the browser ([#591](https://github.com/sruja-ai/sruja/issues/591)) ([e4ec995](https://github.com/sruja-ai/sruja/commit/e4ec995c2ff1df493f9e7a56c3b501a437f1dcf5))
* **blocks:** choose the shape of a custom block type ([#640](https://github.com/sruja-ai/sruja/issues/640)) ([1e5dd1d](https://github.com/sruja-ai/sruja/commit/1e5dd1d062728cf3b5815dedd57b0809c2e2a21a))
* **blocks:** offer a General kind for concepts no built-in type describes ([#642](https://github.com/sruja-ai/sruja/issues/642)) ([d64f658](https://github.com/sruja-ai/sruja/commit/d64f658b60054b03eedeec5e6b52bfe42ee25d0c))
* **brand:** restore Sruja wordmark and add social preview meta tags ([#543](https://github.com/sruja-ai/sruja/issues/543)) ([06820f4](https://github.com/sruja-ai/sruja/commit/06820f400f4676f78cc280d80bfc445fdc8528ee))
* **canvas:** describe each sample and drop New system on a blank system ([#485](https://github.com/sruja-ai/sruja/issues/485)) ([3a4dbe8](https://github.com/sruja-ai/sruja/commit/3a4dbe857f3cb522f082f24794d8e171b56cb7d1)), closes [#470](https://github.com/sruja-ai/sruja/issues/470)
* **canvas:** draw a custom block type in the shape its diagram names ([#634](https://github.com/sruja-ai/sruja/issues/634)) ([0cc62e6](https://github.com/sruja-ai/sruja/commit/0cc62e66db2cb97ed422d9ba3d45e58eb7186ac6))
* **canvas:** start a connection from the selected block with Shift+L ([#540](https://github.com/sruja-ai/sruja/issues/540)) ([3516e87](https://github.com/sruja-ai/sruja/commit/3516e87ace106480566c643ecce107d71e836962))
* **cli:** check a versioned block library and preview adding it ([#575](https://github.com/sruja-ai/sruja/issues/575)) ([f290118](https://github.com/sruja-ai/sruja/commit/f29011814b05d00b4843023858ab2cc22c23346f))
* **cli:** compare a resource inventory with a diagram ([#600](https://github.com/sruja-ai/sruja/issues/600)) ([194672c](https://github.com/sruja-ai/sruja/commit/194672ce33bdc0150d5be031b09c0d436558c885))
* **clipboard:** bring custom block types along when blocks are pasted into another diagram ([#641](https://github.com/sruja-ai/sruja/issues/641)) ([13ab0f5](https://github.com/sruja-ai/sruja/commit/13ab0f59b6c8babff26cc3b9ad4f25adcfb179dc))
* **compare:** compare a resource inventory in the browser ([#616](https://github.com/sruja-ai/sruja/issues/616)) ([d3f2435](https://github.com/sruja-ai/sruja/commit/d3f24355e113e16a48725b8c669588acfd73d15e))
* **compare:** list the blocks and connections that differ between two designs ([#536](https://github.com/sruja-ai/sruja/issues/536)) ([e8bf787](https://github.com/sruja-ai/sruja/commit/e8bf7876e3bc5ecc13aef30599ac822be4223be5))
* **compare:** show the differences between two designs on the diagram ([#550](https://github.com/sruja-ai/sruja/issues/550)) ([7616043](https://github.com/sruja-ai/sruja/commit/761604348897d2d31c8876611afb5c52185919d2))
* **context:** explore system diagrams, journeys and dependencies from CLI and MCP ([#325](https://github.com/sruja-ai/sruja/issues/325)) ([23de1ff](https://github.com/sruja-ai/sruja/commit/23de1ff64b1e7a25498e95083e05c3cf7160d90f))
* **context:** trace component URLs and downstream connections through MCP ([#336](https://github.com/sruja-ai/sruja/issues/336)) ([35f7567](https://github.com/sruja-ai/sruja/commit/35f7567033fdc4e104e4a5f91689ec7439c05d13))
* **help:** find the guides from the Help sheet ([#624](https://github.com/sruja-ai/sruja/issues/624)) ([d7fd296](https://github.com/sruja-ai/sruja/commit/d7fd2965717bb7c608ea04db036991eb6521b036))
* **library:** find and open a listed system from the Workspace ([#606](https://github.com/sruja-ai/sruja/issues/606)) ([1a03da5](https://github.com/sruja-ai/sruja/commit/1a03da5993ab4349a1092772ffdeba3741207f74))
* **library:** list the systems that need attention, and why ([#629](https://github.com/sruja-ai/sruja/issues/629)) ([b7d0894](https://github.com/sruja-ai/sruja/commit/b7d08943cd62ede58ce6f052edb32d06a3be2f1b))
* **links:** attach links to a flow ([#570](https://github.com/sruja-ai/sruja/issues/570)) ([0a943b1](https://github.com/sruja-ai/sruja/commit/0a943b1e20e184b132d53807f01407329e1af57e)), closes [#569](https://github.com/sruja-ai/sruja/issues/569)
* **links:** show everything a link touches and what depends on it ([#583](https://github.com/sruja-ai/sruja/issues/583)) ([140d4b9](https://github.com/sruja-ai/sruja/commit/140d4b9c6715e21e01d4a751675287a88bc476f3))
* **links:** show where else a link is used in the diagram ([#559](https://github.com/sruja-ai/sruja/issues/559)) ([0d0c61f](https://github.com/sruja-ai/sruja/commit/0d0c61f9e5b5216d0973b4b5ffd08b95cceeb2db))
* **onboarding:** offer a walkthrough of a first review ([#453](https://github.com/sruja-ai/sruja/issues/453)) ([fc2f68a](https://github.com/sruja-ai/sruja/commit/fc2f68ac9eb4190dfa0229be98cacd04ed4b5b0f))
* **policies:** say where a policy check comes from and who owns it ([#625](https://github.com/sruja-ai/sruja/issues/625)) ([b5793e4](https://github.com/sruja-ai/sruja/commit/b5793e45875523fedddebff439c9bc4018aa7018))
* **policies:** write and change review policies in the browser ([#597](https://github.com/sruja-ai/sruja/issues/597)) ([a1a133f](https://github.com/sruja-ai/sruja/commit/a1a133f110fc8f9ddebe513e772cf649284e9a97))
* **properties:** attach links to outside records to blocks, connections and diagrams ([#530](https://github.com/sruja-ai/sruja/issues/530)) ([6e53dc0](https://github.com/sruja-ai/sruja/commit/6e53dc0f2f1956231ba08edec58f2b3b585b9f5b))
* **resources:** keep confirmed resource matches in the diagram ([#607](https://github.com/sruja-ai/sruja/issues/607)) ([4994054](https://github.com/sruja-ai/sruja/commit/4994054ed8979442d951efdc2b25aca759afc833))
* **review:** add, update and remove a team policy in the diagram's review ([#594](https://github.com/sruja-ai/sruja/issues/594)) ([5ac7aab](https://github.com/sruja-ai/sruja/commit/5ac7aab0396d8cf25cbda4ab47861931f1512ba1))
* **review:** keep a team's review rules with the diagram ([#587](https://github.com/sruja-ai/sruja/issues/587)) ([0593672](https://github.com/sruja-ai/sruja/commit/059367261116d607da49751fc4f945d9dfeda57d))
* **review:** separate deployment assumptions from conceptual design questions ([#533](https://github.com/sruja-ai/sruja/issues/533)) ([c1e73a8](https://github.com/sruja-ai/sruja/commit/c1e73a837e4468f70b81ae3270ca20a6163fa2d7))
* **rules:** declare the kind of every core rule explicitly ([#419](https://github.com/sruja-ai/sruja/issues/419)) ([61c67bc](https://github.com/sruja-ai/sruja/commit/61c67bc9b410e524f730abb553fe2b45f64ac889))
* **share:** add a searchable Workspace directory of team links ([#585](https://github.com/sruja-ai/sruja/issues/585)) ([5a1895a](https://github.com/sruja-ai/sruja/commit/5a1895a76e3fb1a809afd3b1e21fe2f70a1fba7f))
* **share:** keep a team link to named readers ([#609](https://github.com/sruja-ai/sruja/issues/609)) ([2a3b91a](https://github.com/sruja-ai/sruja/commit/2a3b91a0573b0e10de8e0711a3ea8f10b6e3d344))
* **share:** keep feedback threads with a team link ([#615](https://github.com/sruja-ai/sruja/issues/615)) ([d6b4d65](https://github.com/sruja-ai/sruja/commit/d6b4d652b4f511a67be40b417136cd992aed25db))
* **share:** let an owner add publishers and hand a team link over ([#596](https://github.com/sruja-ai/sruja/issues/596)) ([204d32f](https://github.com/sruja-ai/sruja/commit/204d32ff3548b72e9dc9da1ec1948757b64f6b56))
* **share:** let an owner list a team link in the Workspace directory ([#598](https://github.com/sruja-ai/sruja/issues/598)) ([8aa4eb0](https://github.com/sruja-ai/sruja/commit/8aa4eb039cb4e2dc11a8907648c10601054deb88))
* **share:** show and change who may publish to a team link ([#613](https://github.com/sruja-ai/sruja/issues/613)) ([74abc18](https://github.com/sruja-ai/sruja/commit/74abc184f8d46f053edd27b46414e5597f90d222))
* **skills:** add portable Sruja skill and MCP capability helper ([#514](https://github.com/sruja-ai/sruja/issues/514)) ([c338a1b](https://github.com/sruja-ai/sruja/commit/c338a1b953dc739c5655d53cb211c06c2071528c))
* **standalone:** package the editor as a versioned offline bundle ([#424](https://github.com/sruja-ai/sruja/issues/424)) ([2dfba1c](https://github.com/sruja-ai/sruja/commit/2dfba1cae655496508da8bc0e600187b7affe4b8))
* **systems:** name an untitled system after its main diagram ([#546](https://github.com/sruja-ai/sruja/issues/546)) ([90ca96a](https://github.com/sruja-ai/sruja/commit/90ca96a476a0ef61cb560d2bc3f799d6b2de8122)), closes [#545](https://github.com/sruja-ai/sruja/issues/545)
* **timeline:** add Architecture timeline dialog and More menu entry ([#556](https://github.com/sruja-ai/sruja/issues/556)) ([06f92d1](https://github.com/sruja-ai/sruja/commit/06f92d1c2fdf59ecdcf8c212c2a583b9c7bfa90f))
* **timeline:** add revision timeline and diff data layer ([#551](https://github.com/sruja-ai/sruja/issues/551)) ([e51a93a](https://github.com/sruja-ai/sruja/commit/e51a93a1b819ce3083c2ada1d7898c4e8c881d1e))
* **tooling:** explain reservations and flag potential stale claims ([#439](https://github.com/sruja-ai/sruja/issues/439)) ([ce3c720](https://github.com/sruja-ai/sruja/commit/ce3c7207e7d216305a6ef53ad8f86f4531410bf0))
* **tooling:** prioritize product tasks over routine maintenance ([#460](https://github.com/sruja-ai/sruja/issues/460)) ([ebcd417](https://github.com/sruja-ai/sruja/commit/ebcd417b603124c2a85445e3afc87d3c89ddd63a))
* **tooling:** shortlist ready tasks and read one issue at a time ([#414](https://github.com/sruja-ai/sruja/issues/414)) ([afb94ea](https://github.com/sruja-ai/sruja/commit/afb94ea6d27c80c1afac98207792657100c07af3))


### Bug Fixes

* **a11y:** raise team group contrast, wire palette tabs, and name compact switcher ([#526](https://github.com/sruja-ai/sruja/issues/526)) ([fec61be](https://github.com/sruja-ai/sruja/commit/fec61be88f3f3fc3d8c49698252b82f8316dc6a2))
* **build:** keep the Firestore library out of the page's type check ([#604](https://github.com/sruja-ai/sruja/issues/604)) ([718197f](https://github.com/sruja-ai/sruja/commit/718197f89770c114f2e3472791fb2eef78c01ad6))
* **canvas:** distinguish default service settings from verified deployment facts ([#527](https://github.com/sruja-ai/sruja/issues/527)) ([f506837](https://github.com/sruja-ai/sruja/commit/f50683769d0027ffe0069e19f61058675d151db1))
* **canvas:** fit wide diagrams below the manual zoom limit ([#334](https://github.com/sruja-ai/sruja/issues/334)) ([8007c76](https://github.com/sruja-ai/sruja/commit/8007c767c503f89ef05d6a7674e5047542e4b6a7))
* **canvas:** group zoom readout with canvas zoom controls ([#525](https://github.com/sruja-ai/sruja/issues/525)) ([10e4905](https://github.com/sruja-ai/sruja/commit/10e490543db5d4452d09142c12cf0c5471a91b8a))
* **canvas:** hang the drill-down mark on the block's bottom edge and keep marks off zoomed-out blocks ([#444](https://github.com/sruja-ai/sruja/issues/444)) ([8db3cea](https://github.com/sruja-ai/sruja/commit/8db3cea79c2787b5c804787d81674dae3aa3363a))
* **canvas:** preserve metadata when pasting blocks ([#535](https://github.com/sruja-ai/sruja/issues/535)) ([9c0bfa3](https://github.com/sruja-ai/sruja/commit/9c0bfa37ccca102fa3b9982f1e42cbbbb017f65d))
* **canvas:** put a badge's question list away when a tap opens Review over it ([#488](https://github.com/sruja-ai/sruja/issues/488)) ([0ca55a7](https://github.com/sruja-ai/sruja/commit/0ca55a776aa297bca4efc4f56cb4125e3836ebda)), closes [#440](https://github.com/sruja-ai/sruja/issues/440)
* **canvas:** route a connection round a block it does not join ([#652](https://github.com/sruja-ai/sruja/issues/652)) ([bb0fabb](https://github.com/sruja-ai/sruja/commit/bb0fabb22afd3667e260fcb9ddcccd1ac2a55c18))
* **canvas:** say one open question, and how many levels above a stand-in stands ([#479](https://github.com/sruja-ai/sruja/issues/479)) ([3c33417](https://github.com/sruja-ai/sruja/commit/3c33417c0756b2c7ce9216adf8d1987f18f9439b))
* **canvas:** seed the quick-add from a held way key and end its hold ([#457](https://github.com/sruja-ai/sruja/issues/457)) ([7e8834f](https://github.com/sruja-ai/sruja/commit/7e8834fdcfbc8bb7a1dfe8aa2e736003483760f5)), closes [#330](https://github.com/sruja-ai/sruja/issues/330)
* **ci:** make the coverage gate fail without shell errexit ([#426](https://github.com/sruja-ai/sruja/issues/426)) ([aa6c697](https://github.com/sruja-ai/sruja/commit/aa6c697cc6df648095057a8bb7bd8fb63e7f7f98))
* **custom-blocks:** change a defined block type in place ([#586](https://github.com/sruja-ai/sruja/issues/586)) ([cb3ad03](https://github.com/sruja-ai/sruja/commit/cb3ad03506e0e3b8e5f0b1012e3db11a8851ad25))
* **dialog:** keep the focus in a dialog when the control that had it goes away ([#631](https://github.com/sruja-ai/sruja/issues/631)) ([b58dafa](https://github.com/sruja-ai/sruja/commit/b58dafa48eeda4f7841745df71d654cdff575357))
* **dossier:** call a block by its type's label, never its key ([#478](https://github.com/sruja-ai/sruja/issues/478)) ([2d2b151](https://github.com/sruja-ai/sruja/commit/2d2b151e483e6b3c1977ada487b37c1dad9e41a3))
* **examples:** let an example take the place of a first visit's blank system ([#490](https://github.com/sruja-ai/sruja/issues/490)) ([6d9efa9](https://github.com/sruja-ai/sruja/commit/6d9efa9f676d881a5d5d104d6306133f399fe0af))
* **header:** keep the Diagram bar on one row and name the system once ([#498](https://github.com/sruja-ai/sruja/issues/498)) ([bd92a24](https://github.com/sruja-ai/sruja/commit/bd92a24a3242c0f9ae90f66ca8b101a340594285))
* **header:** keep the keyboard focus in the dialogs the system switcher opens ([#504](https://github.com/sruja-ai/sruja/issues/504)) ([59ac066](https://github.com/sruja-ai/sruja/commit/59ac066a9d58298ff3c4f1182219ca35b02f226f))
* **import:** preserve YAML keys after tab indentation ([#343](https://github.com/sruja-ai/sruja/issues/343)) ([7ec1081](https://github.com/sruja-ai/sruja/commit/7ec10819d0264a1d469c73be4136e9b868c5e07d))
* **legend:** anchor the key to its trigger, keep the view still, and put it away with Escape or a reload ([#413](https://github.com/sruja-ai/sruja/issues/413)) ([16722d1](https://github.com/sruja-ai/sruja/commit/16722d12eda7dd136b7ef9611efd215b908e7c98))
* **library:** keep Library open and focus row Actions on Enter rename ([#516](https://github.com/sruja-ai/sruja/issues/516)) ([4f15723](https://github.com/sruja-ai/sruja/commit/4f157234c9d048c68478c25630b1c20fce698b73))
* **links:** shorten long URL tooltips and add scroll cues for place lists ([#568](https://github.com/sruja-ai/sruja/issues/568)) ([9321033](https://github.com/sruja-ai/sruja/commit/9321033f3fd5a1f674e49db95546e53f124c8c3c))
* **map, peek:** say what the row's count counts, and how far above a stand-in stands ([#481](https://github.com/sruja-ai/sruja/issues/481)) ([65b2e6a](https://github.com/sruja-ai/sruja/commit/65b2e6a233fccc5cdd2e60002eaec09559f17ca0))
* **map:** give diagram names and inline rename their own row ([#337](https://github.com/sruja-ai/sruja/issues/337)) ([ba52efb](https://github.com/sruja-ai/sruja/commit/ba52efbc230f1b9092f63faae399b97bff702a10))
* **mcp:** report the CLI package version at initialization ([#357](https://github.com/sruja-ai/sruja/issues/357)) ([25f54b9](https://github.com/sruja-ai/sruja/commit/25f54b94e9a37bed0f34f0a212b456fc7984469a))
* **model:** refuse a file with too many block types instead of dropping some ([#557](https://github.com/sruja-ai/sruja/issues/557)) ([cda3203](https://github.com/sruja-ai/sruja/commit/cda3203ce46b317270d1740b0d8859c020ba3590))
* **model:** reject custom block types beyond the file limit ([#542](https://github.com/sruja-ai/sruja/issues/542)) ([e90b494](https://github.com/sruja-ai/sruja/commit/e90b494485aa58dd708a66e4da34aa3188804f4e))
* **more:** bring a row focused by keyboard wholly into view in Firefox ([#589](https://github.com/sruja-ai/sruja/issues/589)) ([7b82d37](https://github.com/sruja-ai/sruja/commit/7b82d3776f3c38e056ce19cc6f5396449468c62d))
* **more:** fade the edges of the More sheet while rows continue ([#581](https://github.com/sruja-ai/sruja/issues/581)) ([fb489b1](https://github.com/sruja-ai/sruja/commit/fb489b1375e7797112fe7eade2e0116b5d048d38))
* **more:** leave the drawing's rows out of the sheet under the overview ([#477](https://github.com/sruja-ai/sruja/issues/477)) ([8a98f8a](https://github.com/sruja-ai/sruja/commit/8a98f8a0a505c576864b3a7395ce26d70bc58148))
* **overview:** give the loading line and the context boxes room ([#496](https://github.com/sruja-ai/sruja/issues/496)) ([1eb6127](https://github.com/sruja-ai/sruja/commit/1eb61272ce551cc8b5ca9b5582eac9ca66aae04a))
* **overview:** keep context labels at full size during resize ([#519](https://github.com/sruja-ai/sruja/issues/519)) ([c368c7b](https://github.com/sruja-ai/sruja/commit/c368c7b6b4faf3d15dc966800b5db0fb97dd786c))
* **overview:** keep phone tabs on one row and offer the description edit there ([#491](https://github.com/sruja-ai/sruja/issues/491)) ([3590c8d](https://github.com/sruja-ai/sruja/commit/3590c8d8b9693f745d147af252deef6b25f120b3))
* **overview:** make the page a main landmark and name participants as drawn ([#486](https://github.com/sruja-ai/sruja/issues/486)) ([fb66a72](https://github.com/sruja-ai/sruja/commit/fb66a727c1d1b83b90c783867e26259ad03bd477)), closes [#464](https://github.com/sruja-ai/sruja/issues/464)
* **overview:** play scenarios from the journeys list ([#475](https://github.com/sruja-ai/sruja/issues/475)) ([5f5d6e5](https://github.com/sruja-ai/sruja/commit/5f5d6e5e20a5b173ab28042058bd7b5168d0d8f5))
* **overview:** say how fresh the reading is, and pin the journeys subtitle ([#564](https://github.com/sruja-ai/sruja/issues/564)) ([891b766](https://github.com/sruja-ai/sruja/commit/891b766024100d31ce6e82192a8c6e8447d16709))
* **panels:** give the focus to the field after Reset or Clear ([#495](https://github.com/sruja-ai/sruja/issues/495)) ([17ef596](https://github.com/sruja-ai/sruja/commit/17ef596a47c2a229c81a4672cc8961eab95fefa6))
* **panels:** show a message when a lazy part cannot be loaded ([#663](https://github.com/sruja-ai/sruja/issues/663)) ([e0a61b4](https://github.com/sruja-ai/sruja/commit/e0a61b4b9a9f1b2bdb31120985b7be8b0da993e5))
* **panels:** show each block once in the icon rail and name the Next group ([#493](https://github.com/sruja-ai/sruja/issues/493)) ([bb50eb1](https://github.com/sruja-ai/sruja/commit/bb50eb1b6b3ea60b85a7c9bc2a4363b4812c0c13)), closes [#469](https://github.com/sruja-ai/sruja/issues/469)
* **panels:** widen the diagram name and raise the connection label ([#492](https://github.com/sruja-ai/sruja/issues/492)) ([065bd3c](https://github.com/sruja-ai/sruja/commit/065bd3c0f57865c5d21ec2b6fb6abe89cf49af0e))
* **phone:** frame the whole drawing on first open and name the bar's actions ([#441](https://github.com/sruja-ai/sruja/issues/441)) ([a8650ed](https://github.com/sruja-ai/sruja/commit/a8650ed42666cbd496941f2dfc01554ff2d7f9ce))
* **phone:** keep Share reachable in the More sheet and key its sections uniquely ([#447](https://github.com/sruja-ai/sruja/issues/447)) ([b4865d7](https://github.com/sruja-ai/sruja/commit/b4865d7eab622385e25be38724ed67b8190e5a29))
* **playback:** keep controls and active blocks visible on landscape phones ([#539](https://github.com/sruja-ai/sruja/issues/539)) ([ee9627c](https://github.com/sruja-ai/sruja/commit/ee9627c5c7e36d6d37baa4a2c2760dc8ab2fae25))
* **policy:** distinguish missing evidence and reject ambiguous imports ([#367](https://github.com/sruja-ai/sruja/issues/367)) ([8e979f0](https://github.com/sruja-ai/sruja/commit/8e979f0bdd2a46a42675013c35e9eccb9daa6277))
* **policy:** show the latest import outcome and keep retry focus ([#386](https://github.com/sruja-ai/sruja/issues/386)) ([fb790d9](https://github.com/sruja-ai/sruja/commit/fb790d99adbe90e505b061e84ea14910220ff1ec))
* **policy:** stop an import that is still reading when its dialog is dismissed ([#452](https://github.com/sruja-ai/sruja/issues/452)) ([288d5ec](https://github.com/sruja-ai/sruja/commit/288d5ec96e624dbde6ce6f8c35c76e624364f507))
* **presentation:** preserve the current step when opening a child diagram ([#333](https://github.com/sruja-ai/sruja/issues/333)) ([e1732e9](https://github.com/sruja-ai/sruja/commit/e1732e9c2d7d8f6577a06ca3bf6f960f418373a2))
* **present:** fit the step again when the canvas changes size under a talk ([#476](https://github.com/sruja-ai/sruja/issues/476)) ([369217c](https://github.com/sruja-ai/sruja/commit/369217cc0a1ef21626c8d2f50cb63c467664caa4))
* **present:** keep the marks on one row and follow a step on a phone ([#425](https://github.com/sruja-ai/sruja/issues/425)) ([8502212](https://github.com/sruja-ai/sruja/commit/850221283344d5c06fa6116455ef43fff605ac01))
* **present:** read the zoom only once the camera has landed ([#456](https://github.com/sruja-ai/sruja/issues/456)) ([8403c2f](https://github.com/sruja-ai/sruja/commit/8403c2f4ecf17fb15ecf8b0c2c2c0948e627785f))
* **properties:** name Reset and Clear for their field, and keep Back to review at the top ([#480](https://github.com/sruja-ai/sruja/issues/480)) ([3e66455](https://github.com/sruja-ai/sruja/commit/3e66455a92cf56221d41d50cfa1fb589ca14d3b9))
* **review,overview:** say Save answer, name the starter pack, and count blocks inside ([#555](https://github.com/sruja-ai/sruja/issues/555)) ([fe0cadb](https://github.com/sruja-ai/sruja/commit/fe0cadb44b14a4242b9b7c7afe2f53bfddf3382f))
* **review:** dim unrelated canvas items after a review jump ([#523](https://github.com/sruja-ai/sruja/issues/523)) ([1db5633](https://github.com/sruja-ai/sruja/commit/1db563361941c029e870843a9081a99c66414895))
* **review:** keep card actions on show at rest, open the ways from the why, and put a phone's press on the canvas ([#454](https://github.com/sruja-ai/sruja/issues/454)) ([ab593c3](https://github.com/sruja-ai/sruja/commit/ab593c3553ee1c1c151daf43d8228da587e8228b))
* **review:** make overflowing block names keyboard accessible ([#335](https://github.com/sruja-ai/sruja/issues/335)) ([a651611](https://github.com/sruja-ai/sruja/commit/a651611ec168c8fb1896292016ce237951d613c6))
* **review:** report a changed block type and a moved connection when versions are compared ([#639](https://github.com/sruja-ai/sruja/issues/639)) ([853a9f4](https://github.com/sruja-ai/sruja/commit/853a9f425fdf5cbf26e788deef032b7e144625b2))
* **review:** report removed owners and enlarge mobile review controls ([#365](https://github.com/sruja-ai/sruja/issues/365)) ([73f057d](https://github.com/sruja-ai/sruja/commit/73f057d7619eb22630e75517c038bab1b57627f2))
* **review:** save an answer typed on a touch screen in Firefox ([#529](https://github.com/sruja-ai/sruja/issues/529)) ([83d7f61](https://github.com/sruja-ai/sruja/commit/83d7f6117021d28b15d12a10b6259f021da53b22)), closes [#517](https://github.com/sruja-ai/sruja/issues/517)
* **review:** say on each card whether the finding blocks CI, and count the blockers ([#450](https://github.com/sruja-ai/sruja/issues/450)) ([67990a2](https://github.com/sruja-ai/sruja/commit/67990a2efa560e7ec20501cc8ab2733fabfe1974)), closes [#449](https://github.com/sruja-ai/sruja/issues/449)
* **review:** say what became of a cleared question on the way back ([#512](https://github.com/sruja-ai/sruja/issues/512)) ([49c9afb](https://github.com/sruja-ai/sruja/commit/49c9afb40499eacedc4d1dda681befea90cc51a0))
* **review:** show an answered card's date in the reader's language ([#500](https://github.com/sruja-ai/sruja/issues/500)) ([0220d6f](https://github.com/sruja-ai/sruja/commit/0220d6fd37f02ecf5615b303159418d95ad9f661))
* **review:** show the selected block beside the target property ([#328](https://github.com/sruja-ai/sruja/issues/328)) ([7bd8093](https://github.com/sruja-ai/sruja/commit/7bd809326aa610ad8275a0831b9ef6d4346ee533))
* **share:** keep the conflict when the latest version cannot be opened ([#637](https://github.com/sruja-ai/sruja/issues/637)) ([7dced7b](https://github.com/sruja-ai/sruja/commit/7dced7b8fbf3ce4acb98a06c67a916ce1abfec46))
* **share:** move a link's versions, watchers and channels to its new expiry on publish ([#658](https://github.com/sruja-ai/sruja/issues/658)) ([5a6e8ed](https://github.com/sruja-ai/sruja/commit/5a6e8ed41a7763abb72ff69a181c7209342d0f67))
* **share:** publish and stop only the diagram the sheet was opened for ([#633](https://github.com/sruja-ai/sruja/issues/633)) ([2dc3c5c](https://github.com/sruja-ai/sruja/commit/2dc3c5c64f76fd5420dcdd8ba1c726b56d75079d))
* **share:** tighten webhook posts, the channel test and watcher records ([#659](https://github.com/sruja-ai/sruja/issues/659)) ([35f8f21](https://github.com/sruja-ai/sruja/commit/35f8f2145dc7ec1f9e4935e88a32c1df19205e11))
* **sharing:** provision Firebase session access for the runtime ([#434](https://github.com/sruja-ai/sruja/issues/434)) ([#435](https://github.com/sruja-ai/sruja/issues/435)) ([180e8bf](https://github.com/sruja-ai/sruja/commit/180e8bf94935c68f3c3d5796f1fe1cb57d899a38))
* **smoke:** seed the 300-block perf run with a current saved system ([499760c](https://github.com/sruja-ai/sruja/commit/499760cb63bd911b90e5067db802c11618ba990d))
* **standalone:** say a team link cannot open where this build has no sign-in ([ae5caed](https://github.com/sruja-ai/sruja/commit/ae5caed7b3bfcfaf10e0455028e4f5c38f28cdb8))
* **ui:** balance the Library head, nest child diagrams, and quiet the waiting sign-in ([#552](https://github.com/sruja-ai/sruja/issues/552)) ([bbae8d5](https://github.com/sruja-ai/sruja/commit/bbae8d556f23da3825cc898fbf25838479dfe59f))
* **ui:** use a dark surface for success and info toasts in dark mode ([#506](https://github.com/sruja-ai/sruja/issues/506)) ([7607e94](https://github.com/sruja-ai/sruja/commit/7607e943758cf92ea68b14b1a284ba8571eb8924))


### Performance Improvements

* **app:** fetch menu sheets after the first load ([#573](https://github.com/sruja-ai/sruja/issues/573)) ([b265011](https://github.com/sruja-ai/sruja/commit/b2650110c64890f1a0e65c606366636cf81c5d86))
* **app:** load the diagram schema only when a diagram is checked ([#612](https://github.com/sruja-ai/sruja/issues/612)) ([0fa3d55](https://github.com/sruja-ai/sruja/commit/0fa3d55e286dc56910baa61f05226ac56896697e))
* **startup:** fetch the readers of deployment files when a file is chosen ([#635](https://github.com/sruja-ai/sruja/issues/635)) ([74594da](https://github.com/sruja-ai/sruja/commit/74594dac72402aeeaa222321d7b53182e2470b22))

## [0.8.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.7.3...sruja-v0.8.0) (2026-12-23)


### Features

* **blocks:** add, update and save block libraries in the browser ([#591](https://github.com/sruja-ai/sruja/issues/591)) ([e4ec995](https://github.com/sruja-ai/sruja/commit/e4ec995c2ff1df493f9e7a56c3b501a437f1dcf5))
* **brand:** restore Sruja wordmark and add social preview meta tags ([#543](https://github.com/sruja-ai/sruja/issues/543)) ([06820f4](https://github.com/sruja-ai/sruja/commit/06820f400f4676f78cc280d80bfc445fdc8528ee))
* **canvas:** start a connection from the selected block with Shift+L ([#540](https://github.com/sruja-ai/sruja/issues/540)) ([3516e87](https://github.com/sruja-ai/sruja/commit/3516e87ace106480566c643ecce107d71e836962))
* **cli:** check a versioned block library and preview adding it ([#575](https://github.com/sruja-ai/sruja/issues/575)) ([f290118](https://github.com/sruja-ai/sruja/commit/f29011814b05d00b4843023858ab2cc22c23346f))
* **cli:** compare a resource inventory with a diagram ([#600](https://github.com/sruja-ai/sruja/issues/600)) ([194672c](https://github.com/sruja-ai/sruja/commit/194672ce33bdc0150d5be031b09c0d436558c885))
* **compare:** list the blocks and connections that differ between two designs ([#536](https://github.com/sruja-ai/sruja/issues/536)) ([e8bf787](https://github.com/sruja-ai/sruja/commit/e8bf7876e3bc5ecc13aef30599ac822be4223be5))
* **compare:** show the differences between two designs on the diagram ([#550](https://github.com/sruja-ai/sruja/issues/550)) ([7616043](https://github.com/sruja-ai/sruja/commit/761604348897d2d31c8876611afb5c52185919d2))
* **links:** attach links to a flow ([#570](https://github.com/sruja-ai/sruja/issues/570)) ([0a943b1](https://github.com/sruja-ai/sruja/commit/0a943b1e20e184b132d53807f01407329e1af57e)), closes [#569](https://github.com/sruja-ai/sruja/issues/569)
* **links:** show everything a link touches and what depends on it ([#583](https://github.com/sruja-ai/sruja/issues/583)) ([140d4b9](https://github.com/sruja-ai/sruja/commit/140d4b9c6715e21e01d4a751675287a88bc476f3))
* **links:** show where else a link is used in the diagram ([#559](https://github.com/sruja-ai/sruja/issues/559)) ([0d0c61f](https://github.com/sruja-ai/sruja/commit/0d0c61f9e5b5216d0973b4b5ffd08b95cceeb2db))
* **policies:** write and change review policies in the browser ([#597](https://github.com/sruja-ai/sruja/issues/597)) ([a1a133f](https://github.com/sruja-ai/sruja/commit/a1a133f110fc8f9ddebe513e772cf649284e9a97))
* **properties:** attach links to outside records to blocks, connections and diagrams ([#530](https://github.com/sruja-ai/sruja/issues/530)) ([6e53dc0](https://github.com/sruja-ai/sruja/commit/6e53dc0f2f1956231ba08edec58f2b3b585b9f5b))
* **resources:** keep confirmed resource matches in the diagram ([#607](https://github.com/sruja-ai/sruja/issues/607)) ([4994054](https://github.com/sruja-ai/sruja/commit/4994054ed8979442d951efdc2b25aca759afc833))
* **review:** add, update and remove a team policy in the diagram's review ([#594](https://github.com/sruja-ai/sruja/issues/594)) ([5ac7aab](https://github.com/sruja-ai/sruja/commit/5ac7aab0396d8cf25cbda4ab47861931f1512ba1))
* **review:** keep a team's review rules with the diagram ([#587](https://github.com/sruja-ai/sruja/issues/587)) ([0593672](https://github.com/sruja-ai/sruja/commit/059367261116d607da49751fc4f945d9dfeda57d))
* **review:** separate deployment assumptions from conceptual design questions ([#533](https://github.com/sruja-ai/sruja/issues/533)) ([c1e73a8](https://github.com/sruja-ai/sruja/commit/c1e73a837e4468f70b81ae3270ca20a6163fa2d7))
* **share:** add a searchable Workspace directory of team links ([#585](https://github.com/sruja-ai/sruja/issues/585)) ([5a1895a](https://github.com/sruja-ai/sruja/commit/5a1895a76e3fb1a809afd3b1e21fe2f70a1fba7f))
* **share:** keep a team link to named readers ([#609](https://github.com/sruja-ai/sruja/issues/609)) ([2a3b91a](https://github.com/sruja-ai/sruja/commit/2a3b91a0573b0e10de8e0711a3ea8f10b6e3d344))
* **share:** let an owner add publishers and hand a team link over ([#596](https://github.com/sruja-ai/sruja/issues/596)) ([204d32f](https://github.com/sruja-ai/sruja/commit/204d32ff3548b72e9dc9da1ec1948757b64f6b56))
* **share:** let an owner list a team link in the Workspace directory ([#598](https://github.com/sruja-ai/sruja/issues/598)) ([8aa4eb0](https://github.com/sruja-ai/sruja/commit/8aa4eb039cb4e2dc11a8907648c10601054deb88))
* **systems:** name an untitled system after its main diagram ([#546](https://github.com/sruja-ai/sruja/issues/546)) ([90ca96a](https://github.com/sruja-ai/sruja/commit/90ca96a476a0ef61cb560d2bc3f799d6b2de8122)), closes [#545](https://github.com/sruja-ai/sruja/issues/545)
* **timeline:** add revision timeline and diff data layer ([#551](https://github.com/sruja-ai/sruja/issues/551)) ([e51a93a](https://github.com/sruja-ai/sruja/commit/e51a93a1b819ce3083c2ada1d7898c4e8c881d1e))


### Bug Fixes

* **build:** keep the Firestore library out of the page's type check ([#604](https://github.com/sruja-ai/sruja/issues/604)) ([718197f](https://github.com/sruja-ai/sruja/commit/718197f89770c114f2e3472791fb2eef78c01ad6))
* **canvas:** preserve metadata when pasting blocks ([#535](https://github.com/sruja-ai/sruja/issues/535)) ([9c0bfa3](https://github.com/sruja-ai/sruja/commit/9c0bfa37ccca102fa3b9982f1e42cbbbb017f65d))
* **custom-blocks:** change a defined block type in place ([#586](https://github.com/sruja-ai/sruja/issues/586)) ([cb3ad03](https://github.com/sruja-ai/sruja/commit/cb3ad03506e0e3b8e5f0b1012e3db11a8851ad25))
* **links:** shorten long URL tooltips and add scroll cues for place lists ([#568](https://github.com/sruja-ai/sruja/issues/568)) ([9321033](https://github.com/sruja-ai/sruja/commit/9321033f3fd5a1f674e49db95546e53f124c8c3c))
* **model:** refuse a file with too many block types instead of dropping some ([#557](https://github.com/sruja-ai/sruja/issues/557)) ([cda3203](https://github.com/sruja-ai/sruja/commit/cda3203ce46b317270d1740b0d8859c020ba3590))
* **model:** reject custom block types beyond the file limit ([#542](https://github.com/sruja-ai/sruja/issues/542)) ([e90b494](https://github.com/sruja-ai/sruja/commit/e90b494485aa58dd708a66e4da34aa3188804f4e))
* **more:** bring a row focused by keyboard wholly into view in Firefox ([#589](https://github.com/sruja-ai/sruja/issues/589)) ([7b82d37](https://github.com/sruja-ai/sruja/commit/7b82d3776f3c38e056ce19cc6f5396449468c62d))
* **more:** fade the edges of the More sheet while rows continue ([#581](https://github.com/sruja-ai/sruja/issues/581)) ([fb489b1](https://github.com/sruja-ai/sruja/commit/fb489b1375e7797112fe7eade2e0116b5d048d38))
* **overview:** say how fresh the reading is, and pin the journeys subtitle ([#564](https://github.com/sruja-ai/sruja/issues/564)) ([891b766](https://github.com/sruja-ai/sruja/commit/891b766024100d31ce6e82192a8c6e8447d16709))
* **playback:** keep controls and active blocks visible on landscape phones ([#539](https://github.com/sruja-ai/sruja/issues/539)) ([ee9627c](https://github.com/sruja-ai/sruja/commit/ee9627c5c7e36d6d37baa4a2c2760dc8ab2fae25))
* **review,overview:** say Save answer, name the starter pack, and count blocks inside ([#555](https://github.com/sruja-ai/sruja/issues/555)) ([fe0cadb](https://github.com/sruja-ai/sruja/commit/fe0cadb44b14a4242b9b7c7afe2f53bfddf3382f))
* **ui:** balance the Library head, nest child diagrams, and quiet the waiting sign-in ([#552](https://github.com/sruja-ai/sruja/issues/552)) ([bbae8d5](https://github.com/sruja-ai/sruja/commit/bbae8d556f23da3825cc898fbf25838479dfe59f))


### Performance Improvements

* **app:** fetch menu sheets after the first load ([#573](https://github.com/sruja-ai/sruja/issues/573)) ([b265011](https://github.com/sruja-ai/sruja/commit/b2650110c64890f1a0e65c606366636cf81c5d86))
* **app:** load the diagram schema only when a diagram is checked ([#612](https://github.com/sruja-ai/sruja/issues/612)) ([0fa3d55](https://github.com/sruja-ai/sruja/commit/0fa3d55e286dc56910baa61f05226ac56896697e))

## [0.7.3](https://github.com/sruja-ai/sruja/compare/sruja-v0.7.2...sruja-v0.7.3) (2026-12-23)


### Bug Fixes

* **a11y:** raise team group contrast, wire palette tabs, and name compact switcher ([#526](https://github.com/sruja-ai/sruja/issues/526)) ([fec61be](https://github.com/sruja-ai/sruja/commit/fec61be88f3f3fc3d8c49698252b82f8316dc6a2))
* **canvas:** distinguish default service settings from verified deployment facts ([#527](https://github.com/sruja-ai/sruja/issues/527)) ([f506837](https://github.com/sruja-ai/sruja/commit/f50683769d0027ffe0069e19f61058675d151db1))
* **canvas:** group zoom readout with canvas zoom controls ([#525](https://github.com/sruja-ai/sruja/issues/525)) ([10e4905](https://github.com/sruja-ai/sruja/commit/10e490543db5d4452d09142c12cf0c5471a91b8a))
* **review:** dim unrelated canvas items after a review jump ([#523](https://github.com/sruja-ai/sruja/issues/523)) ([1db5633](https://github.com/sruja-ai/sruja/commit/1db563361941c029e870843a9081a99c66414895))
* **review:** save an answer typed on a touch screen in Firefox ([#529](https://github.com/sruja-ai/sruja/issues/529)) ([83d7f61](https://github.com/sruja-ai/sruja/commit/83d7f6117021d28b15d12a10b6259f021da53b22)), closes [#517](https://github.com/sruja-ai/sruja/issues/517)

## [0.7.2](https://github.com/sruja-ai/sruja/compare/sruja-v0.7.1...sruja-v0.7.2) (2026-12-23)


### Bug Fixes

* **review:** say what became of a cleared question on the way back ([#512](https://github.com/sruja-ai/sruja/issues/512)) ([49c9afb](https://github.com/sruja-ai/sruja/commit/49c9afb40499eacedc4d1dda681befea90cc51a0))

## [0.7.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.7.0...sruja-v0.7.1) (2026-12-23)


### Bug Fixes

* **overview:** keep context labels at full size during resize ([#519](https://github.com/sruja-ai/sruja/issues/519)) ([c368c7b](https://github.com/sruja-ai/sruja/commit/c368c7b6b4faf3d15dc966800b5db0fb97dd786c))

## [0.7.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.6.2...sruja-v0.7.0) (2026-12-23)


### Features

* **skills:** add portable Sruja skill and MCP capability helper ([#514](https://github.com/sruja-ai/sruja/issues/514)) ([c338a1b](https://github.com/sruja-ai/sruja/commit/c338a1b953dc739c5655d53cb211c06c2071528c))


### Bug Fixes

* **library:** keep Library open and focus row Actions on Enter rename ([#516](https://github.com/sruja-ai/sruja/issues/516)) ([4f15723](https://github.com/sruja-ai/sruja/commit/4f157234c9d048c68478c25630b1c20fce698b73))

## [0.6.2](https://github.com/sruja-ai/sruja/compare/sruja-v0.6.1...sruja-v0.6.2) (2026-12-22)


### Bug Fixes

* **header:** keep the keyboard focus in the dialogs the system switcher opens ([#504](https://github.com/sruja-ai/sruja/issues/504)) ([59ac066](https://github.com/sruja-ai/sruja/commit/59ac066a9d58298ff3c4f1182219ca35b02f226f))
* **ui:** use a dark surface for success and info toasts in dark mode ([#506](https://github.com/sruja-ai/sruja/issues/506)) ([7607e94](https://github.com/sruja-ai/sruja/commit/7607e943758cf92ea68b14b1a284ba8571eb8924))

## [0.6.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.6.0...sruja-v0.6.1) (2026-12-22)


### Bug Fixes

* **examples:** let an example take the place of a first visit's blank system ([#490](https://github.com/sruja-ai/sruja/issues/490)) ([6d9efa9](https://github.com/sruja-ai/sruja/commit/6d9efa9f676d881a5d5d104d6306133f399fe0af))
* **header:** keep the Diagram bar on one row and name the system once ([#498](https://github.com/sruja-ai/sruja/issues/498)) ([bd92a24](https://github.com/sruja-ai/sruja/commit/bd92a24a3242c0f9ae90f66ca8b101a340594285))
* **overview:** give the loading line and the context boxes room ([#496](https://github.com/sruja-ai/sruja/issues/496)) ([1eb6127](https://github.com/sruja-ai/sruja/commit/1eb61272ce551cc8b5ca9b5582eac9ca66aae04a))
* **overview:** keep phone tabs on one row and offer the description edit there ([#491](https://github.com/sruja-ai/sruja/issues/491)) ([3590c8d](https://github.com/sruja-ai/sruja/commit/3590c8d8b9693f745d147af252deef6b25f120b3))
* **panels:** give the focus to the field after Reset or Clear ([#495](https://github.com/sruja-ai/sruja/issues/495)) ([17ef596](https://github.com/sruja-ai/sruja/commit/17ef596a47c2a229c81a4672cc8961eab95fefa6))
* **panels:** show each block once in the icon rail and name the Next group ([#493](https://github.com/sruja-ai/sruja/issues/493)) ([bb50eb1](https://github.com/sruja-ai/sruja/commit/bb50eb1b6b3ea60b85a7c9bc2a4363b4812c0c13)), closes [#469](https://github.com/sruja-ai/sruja/issues/469)
* **panels:** widen the diagram name and raise the connection label ([#492](https://github.com/sruja-ai/sruja/issues/492)) ([065bd3c](https://github.com/sruja-ai/sruja/commit/065bd3c0f57865c5d21ec2b6fb6abe89cf49af0e))
* **review:** show an answered card's date in the reader's language ([#500](https://github.com/sruja-ai/sruja/issues/500)) ([0220d6f](https://github.com/sruja-ai/sruja/commit/0220d6fd37f02ecf5615b303159418d95ad9f661))

## [0.6.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.5.0...sruja-v0.6.0) (2026-12-22)


### Features

* **canvas:** describe each sample and drop New system on a blank system ([#485](https://github.com/sruja-ai/sruja/issues/485)) ([3a4dbe8](https://github.com/sruja-ai/sruja/commit/3a4dbe857f3cb522f082f24794d8e171b56cb7d1)), closes [#470](https://github.com/sruja-ai/sruja/issues/470)


### Bug Fixes

* **canvas:** put a badge's question list away when a tap opens Review over it ([#488](https://github.com/sruja-ai/sruja/issues/488)) ([0ca55a7](https://github.com/sruja-ai/sruja/commit/0ca55a776aa297bca4efc4f56cb4125e3836ebda)), closes [#440](https://github.com/sruja-ai/sruja/issues/440)
* **overview:** make the page a main landmark and name participants as drawn ([#486](https://github.com/sruja-ai/sruja/issues/486)) ([fb66a72](https://github.com/sruja-ai/sruja/commit/fb66a727c1d1b83b90c783867e26259ad03bd477)), closes [#464](https://github.com/sruja-ai/sruja/issues/464)

## [0.5.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.4.1...sruja-v0.5.0) (2026-12-22)


### Features

* **onboarding:** offer a walkthrough of a first review ([#453](https://github.com/sruja-ai/sruja/issues/453)) ([fc2f68a](https://github.com/sruja-ai/sruja/commit/fc2f68ac9eb4190dfa0229be98cacd04ed4b5b0f))
* **tooling:** prioritize product tasks over routine maintenance ([#460](https://github.com/sruja-ai/sruja/issues/460)) ([ebcd417](https://github.com/sruja-ai/sruja/commit/ebcd417b603124c2a85445e3afc87d3c89ddd63a))


### Bug Fixes

* **canvas:** say one open question, and how many levels above a stand-in stands ([#479](https://github.com/sruja-ai/sruja/issues/479)) ([3c33417](https://github.com/sruja-ai/sruja/commit/3c33417c0756b2c7ce9216adf8d1987f18f9439b))
* **canvas:** seed the quick-add from a held way key and end its hold ([#457](https://github.com/sruja-ai/sruja/issues/457)) ([7e8834f](https://github.com/sruja-ai/sruja/commit/7e8834fdcfbc8bb7a1dfe8aa2e736003483760f5)), closes [#330](https://github.com/sruja-ai/sruja/issues/330)
* **dossier:** call a block by its type's label, never its key ([#478](https://github.com/sruja-ai/sruja/issues/478)) ([2d2b151](https://github.com/sruja-ai/sruja/commit/2d2b151e483e6b3c1977ada487b37c1dad9e41a3))
* **map, peek:** say what the row's count counts, and how far above a stand-in stands ([#481](https://github.com/sruja-ai/sruja/issues/481)) ([65b2e6a](https://github.com/sruja-ai/sruja/commit/65b2e6a233fccc5cdd2e60002eaec09559f17ca0))
* **more:** leave the drawing's rows out of the sheet under the overview ([#477](https://github.com/sruja-ai/sruja/issues/477)) ([8a98f8a](https://github.com/sruja-ai/sruja/commit/8a98f8a0a505c576864b3a7395ce26d70bc58148))
* **overview:** play scenarios from the journeys list ([#475](https://github.com/sruja-ai/sruja/issues/475)) ([5f5d6e5](https://github.com/sruja-ai/sruja/commit/5f5d6e5e20a5b173ab28042058bd7b5168d0d8f5))
* **present:** fit the step again when the canvas changes size under a talk ([#476](https://github.com/sruja-ai/sruja/issues/476)) ([369217c](https://github.com/sruja-ai/sruja/commit/369217cc0a1ef21626c8d2f50cb63c467664caa4))
* **properties:** name Reset and Clear for their field, and keep Back to review at the top ([#480](https://github.com/sruja-ai/sruja/issues/480)) ([3e66455](https://github.com/sruja-ai/sruja/commit/3e66455a92cf56221d41d50cfa1fb589ca14d3b9))
* **review:** keep card actions on show at rest, open the ways from the why, and put a phone's press on the canvas ([#454](https://github.com/sruja-ai/sruja/issues/454)) ([ab593c3](https://github.com/sruja-ai/sruja/commit/ab593c3553ee1c1c151daf43d8228da587e8228b))

## [0.4.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.4.0...sruja-v0.4.1) (2026-12-22)


### Bug Fixes

* **canvas:** hang the drill-down mark on the block's bottom edge and keep marks off zoomed-out blocks ([#444](https://github.com/sruja-ai/sruja/issues/444)) ([8db3cea](https://github.com/sruja-ai/sruja/commit/8db3cea79c2787b5c804787d81674dae3aa3363a))
* **phone:** frame the whole drawing on first open and name the bar's actions ([#441](https://github.com/sruja-ai/sruja/issues/441)) ([a8650ed](https://github.com/sruja-ai/sruja/commit/a8650ed42666cbd496941f2dfc01554ff2d7f9ce))
* **phone:** keep Share reachable in the More sheet and key its sections uniquely ([#447](https://github.com/sruja-ai/sruja/issues/447)) ([b4865d7](https://github.com/sruja-ai/sruja/commit/b4865d7eab622385e25be38724ed67b8190e5a29))
* **policy:** stop an import that is still reading when its dialog is dismissed ([#452](https://github.com/sruja-ai/sruja/issues/452)) ([288d5ec](https://github.com/sruja-ai/sruja/commit/288d5ec96e624dbde6ce6f8c35c76e624364f507))
* **present:** read the zoom only once the camera has landed ([#456](https://github.com/sruja-ai/sruja/issues/456)) ([8403c2f](https://github.com/sruja-ai/sruja/commit/8403c2f4ecf17fb15ecf8b0c2c2c0948e627785f))
* **review:** say on each card whether the finding blocks CI, and count the blockers ([#450](https://github.com/sruja-ai/sruja/issues/450)) ([67990a2](https://github.com/sruja-ai/sruja/commit/67990a2efa560e7ec20501cc8ab2733fabfe1974)), closes [#449](https://github.com/sruja-ai/sruja/issues/449)
* **standalone:** say a team link cannot open where this build has no sign-in ([ae5caed](https://github.com/sruja-ai/sruja/commit/ae5caed7b3bfcfaf10e0455028e4f5c38f28cdb8))

## [0.4.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.3.3...sruja-v0.4.0) (2026-12-21)


### Features

* **rules:** declare the kind of every core rule explicitly ([#419](https://github.com/sruja-ai/sruja/issues/419)) ([61c67bc](https://github.com/sruja-ai/sruja/commit/61c67bc9b410e524f730abb553fe2b45f64ac889))
* **standalone:** package the editor as a versioned offline bundle ([#424](https://github.com/sruja-ai/sruja/issues/424)) ([2dfba1c](https://github.com/sruja-ai/sruja/commit/2dfba1cae655496508da8bc0e600187b7affe4b8))
* **tooling:** explain reservations and flag potential stale claims ([#439](https://github.com/sruja-ai/sruja/issues/439)) ([ce3c720](https://github.com/sruja-ai/sruja/commit/ce3c7207e7d216305a6ef53ad8f86f4531410bf0))
* **tooling:** shortlist ready tasks and read one issue at a time ([#414](https://github.com/sruja-ai/sruja/issues/414)) ([afb94ea](https://github.com/sruja-ai/sruja/commit/afb94ea6d27c80c1afac98207792657100c07af3))


### Bug Fixes

* **ci:** make the coverage gate fail without shell errexit ([#426](https://github.com/sruja-ai/sruja/issues/426)) ([aa6c697](https://github.com/sruja-ai/sruja/commit/aa6c697cc6df648095057a8bb7bd8fb63e7f7f98))
* **legend:** anchor the key to its trigger, keep the view still, and put it away with Escape or a reload ([#413](https://github.com/sruja-ai/sruja/issues/413)) ([16722d1](https://github.com/sruja-ai/sruja/commit/16722d12eda7dd136b7ef9611efd215b908e7c98))
* **present:** keep the marks on one row and follow a step on a phone ([#425](https://github.com/sruja-ai/sruja/issues/425)) ([8502212](https://github.com/sruja-ai/sruja/commit/850221283344d5c06fa6116455ef43fff605ac01))
* **sharing:** provision Firebase session access for the runtime ([#434](https://github.com/sruja-ai/sruja/issues/434)) ([#435](https://github.com/sruja-ai/sruja/issues/435)) ([180e8bf](https://github.com/sruja-ai/sruja/commit/180e8bf94935c68f3c3d5796f1fe1cb57d899a38))
* **smoke:** seed the 300-block perf run with a current saved system ([499760c](https://github.com/sruja-ai/sruja/commit/499760cb63bd911b90e5067db802c11618ba990d))

## [0.3.3](https://github.com/sruja-ai/sruja/compare/sruja-v0.3.2...sruja-v0.3.3) (2026-12-21)


### Bug Fixes

* **policy:** show the latest import outcome and keep retry focus ([#386](https://github.com/sruja-ai/sruja/issues/386)) ([fb790d9](https://github.com/sruja-ai/sruja/commit/fb790d99adbe90e505b061e84ea14910220ff1ec))

## [0.3.2](https://github.com/sruja-ai/sruja/compare/sruja-v0.3.1...sruja-v0.3.2) (2026-12-20)


### Bug Fixes

* **policy:** distinguish missing evidence and reject ambiguous imports ([#367](https://github.com/sruja-ai/sruja/issues/367)) ([8e979f0](https://github.com/sruja-ai/sruja/commit/8e979f0bdd2a46a42675013c35e9eccb9daa6277))
* **review:** report removed owners and enlarge mobile review controls ([#365](https://github.com/sruja-ai/sruja/issues/365)) ([73f057d](https://github.com/sruja-ai/sruja/commit/73f057d7619eb22630e75517c038bab1b57627f2))

## [0.3.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.3.0...sruja-v0.3.1) (2026-12-20)


### Bug Fixes

* **mcp:** report the CLI package version at initialization ([#357](https://github.com/sruja-ai/sruja/issues/357)) ([25f54b9](https://github.com/sruja-ai/sruja/commit/25f54b94e9a37bed0f34f0a212b456fc7984469a))

## [0.3.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.2.0...sruja-v0.3.0) (2026-12-20)


### Features

* **context:** trace component URLs and downstream connections through MCP ([#336](https://github.com/sruja-ai/sruja/issues/336)) ([35f7567](https://github.com/sruja-ai/sruja/commit/35f7567033fdc4e104e4a5f91689ec7439c05d13))


### Bug Fixes

* **canvas:** fit wide diagrams below the manual zoom limit ([#334](https://github.com/sruja-ai/sruja/issues/334)) ([8007c76](https://github.com/sruja-ai/sruja/commit/8007c767c503f89ef05d6a7674e5047542e4b6a7))
* **import:** preserve YAML keys after tab indentation ([#343](https://github.com/sruja-ai/sruja/issues/343)) ([7ec1081](https://github.com/sruja-ai/sruja/commit/7ec10819d0264a1d469c73be4136e9b868c5e07d))
* **map:** give diagram names and inline rename their own row ([#337](https://github.com/sruja-ai/sruja/issues/337)) ([ba52efb](https://github.com/sruja-ai/sruja/commit/ba52efbc230f1b9092f63faae399b97bff702a10))
* **presentation:** preserve the current step when opening a child diagram ([#333](https://github.com/sruja-ai/sruja/issues/333)) ([e1732e9](https://github.com/sruja-ai/sruja/commit/e1732e9c2d7d8f6577a06ca3bf6f960f418373a2))
* **review:** make overflowing block names keyboard accessible ([#335](https://github.com/sruja-ai/sruja/issues/335)) ([a651611](https://github.com/sruja-ai/sruja/commit/a651611ec168c8fb1896292016ce237951d613c6))

## [0.2.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.1.0...sruja-v0.2.0) (2026-12-20)


### Features

* **context:** explore system diagrams, journeys and dependencies from CLI and MCP ([#325](https://github.com/sruja-ai/sruja/issues/325)) ([23de1ff](https://github.com/sruja-ai/sruja/commit/23de1ff64b1e7a25498e95083e05c3cf7160d90f))


### Bug Fixes

* **review:** show the selected block beside the target property ([#328](https://github.com/sruja-ai/sruja/issues/328)) ([7bd8093](https://github.com/sruja-ai/sruja/commit/7bd809326aa610ad8275a0831b9ef6d4346ee533))
