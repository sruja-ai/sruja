# Changelog

## [0.28.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.27.0...sruja-v0.28.0) (2027-01-02)


### Features

* **app:** targeted requirement excerpts and a read-only Review Context briefing ([#1563](https://github.com/sruja-ai/sruja/issues/1563)) ([853c5c9](https://github.com/sruja-ai/sruja/commit/853c5c93d9ebb140d0fffb146020ca9c276e16ec))
* **docs:** publish searchable guides and reference pages under /docs/ ([#1513](https://github.com/sruja-ai/sruja/issues/1513)) ([8460e03](https://github.com/sruja-ai/sruja/commit/8460e03de3fc29c42f0f73a7dbd37be30cbf9c2e))
* **editor:** simplify navigation around Diagram, Review, Flows and Changes ([#1477](https://github.com/sruja-ai/sruja/issues/1477)) ([32d20a0](https://github.com/sruja-ai/sruja/commit/32d20a095f732f580e9287f8a1ea00b9e3616ee2))
* **export:** illustrate diagrams, scenarios and stacked retries in SVG ([#1473](https://github.com/sruja-ai/sruja/issues/1473)) ([42f13e0](https://github.com/sruja-ai/sruja/commit/42f13e01cf2bef0a5d2cdd137b73b1bc09b8282d))
* **hosting:** serve Slack and MCP on connect.sruja.ai ([#1479](https://github.com/sruja-ai/sruja/issues/1479)) ([fb60fd7](https://github.com/sruja-ai/sruja/commit/fb60fd7d76cd92f93515837b38346c63eaa654f5))
* **inbox:** open waiting reviews and discussions from a top-bar inbox ([#1110](https://github.com/sruja-ai/sruja/issues/1110)) ([#1561](https://github.com/sruja-ai/sruja/issues/1561)) ([2ccf95e](https://github.com/sruja-ai/sruja/commit/2ccf95eb5acd684208c6864f3eff216e01418d48))
* let signed-in people share a link without the human check ([#1549](https://github.com/sruja-ai/sruja/issues/1549)) ([245f96c](https://github.com/sruja-ai/sruja/commit/245f96c75557aaaa15a7475c294cf4f9ecbc6d3b))
* **review:** grant named access and prepare Slack from the review form ([#1481](https://github.com/sruja-ai/sruja/issues/1481)) ([bbe5b26](https://github.com/sruja-ai/sruja/commit/bbe5b266e33fd685370c876bd1b567e1bc50222f))
* **review:** send private version reviews through Google Chat, Slack or both ([#1517](https://github.com/sruja-ai/sruja/issues/1517)) ([fb0e352](https://github.com/sruja-ai/sruja/commit/fb0e352710d42e70c89508b051597d54e4ea3cae))
* **reviews:** pilot private review messages with one Slack installation per workspace ([#1474](https://github.com/sruja-ai/sruja/issues/1474)) ([b5e5be3](https://github.com/sruja-ai/sruja/commit/b5e5be3bfde9cb3f326e734fbd5ecd4d1f75823d))
* **review:** support multiple verified Workspaces with one Google Chat app ([#1539](https://github.com/sruja-ai/sruja/issues/1539)) ([7afe977](https://github.com/sruja-ai/sruja/commit/7afe9771db1dd534ea54793491c17c93b0906c14))
* **server:** draw a diagram's card in the share service from the public copy ([#1541](https://github.com/sruja-ai/sruja/issues/1541)) ([4424977](https://github.com/sruja-ai/sruja/commit/4424977d7b4f87022dd11850646a359f87a54670))
* **server:** publish, withdraw, report and open a copy behind SHOWCASE ([#1550](https://github.com/sruja-ai/sruja/issues/1550)) ([e1d0cfc](https://github.com/sruja-ai/sruja/commit/e1d0cfc16dac40975b465b55f236ed45ebf6f9b2))
* **server:** serve a public page and its emergency controls behind SHOWCASE ([#1548](https://github.com/sruja-ai/sruja/issues/1548)) ([8bdad6b](https://github.com/sruja-ai/sruja/commit/8bdad6bca96f017a2a30f3b61d112f80331456c7))
* **sharing:** add Viewer and Commenter roles and export version review history ([#1538](https://github.com/sruja-ai/sruja/issues/1538)) ([ad2fc9c](https://github.com/sruja-ai/sruja/commit/ad2fc9c27eee261776e07ee642f5a42dcb936b00))
* **showcase:** build a strict public copy of a diagram ([#1503](https://github.com/sruja-ai/sruja/issues/1503)) ([9c189d9](https://github.com/sruja-ai/sruja/commit/9c189d9852f892ec7df3e77b4a22948f3433b962))
* **slack:** add fail-closed self-service V1 with shared v2 credentials ([#1557](https://github.com/sruja-ai/sruja/issues/1557)) ([6e5ce13](https://github.com/sruja-ai/sruja/commit/6e5ce13e23263641adbc96db6aec2a029ffec106))
* **slack:** add version review cards and optional approvals and comments ([#1515](https://github.com/sruja-ai/sruja/issues/1515)) ([12597cd](https://github.com/sruja-ai/sruja/commit/12597cd138a05af9e4e25f5306929c84fc241eb1))
* **slack:** animate pinned reviews and open a read-only 3D overview ([#1540](https://github.com/sruja-ai/sruja/issues/1540)) ([e5c3044](https://github.com/sruja-ai/sruja/commit/e5c3044ebe132ec7f618820064473f9deba2e02e))
* **slack:** include an opt-in private preview of the pinned review version ([#1518](https://github.com/sruja-ai/sruja/issues/1518)) ([8ae936c](https://github.com/sruja-ai/sruja/commit/8ae936c7410be2d91cdec5e76997daf9e3376dff))


### Bug Fixes

* **ci:** install the share service's dependencies before the browser walks ([#1552](https://github.com/sruja-ai/sruja/issues/1552)) ([4c60919](https://github.com/sruja-ai/sruja/commit/4c609192c49f352583eb4134dc7ee8f47414539f)), refs [#1518](https://github.com/sruja-ai/sruja/issues/1518)
* **editor:** fit touch presentation steps and restore mobile navigation checks ([#1488](https://github.com/sruja-ai/sruja/issues/1488)) ([81c69f1](https://github.com/sruja-ai/sruja/commit/81c69f1fc57884437bd8038961a3847941243002))
* **editor:** keep diagram and scenario titles readable and restore browser checks ([#1480](https://github.com/sruja-ai/sruja/issues/1480)) ([eb929da](https://github.com/sruja-ai/sruja/commit/eb929da6ff907275b275ba0c31eab25d7c3479a4))
* **editor:** keep More visible after adding Illustrate ([#1478](https://github.com/sruja-ai/sruja/issues/1478)) ([4289d70](https://github.com/sruja-ai/sruja/commit/4289d703ebfcc59ed1e3044a962b946dff0560d9))
* **editor:** keep the draft name field usable on short landscape screens ([70b6bb7](https://github.com/sruja-ai/sruja/commit/70b6bb78fea3dceb2dd9986f27396a22180703a5))
* **editor:** preserve the draft name touch target in landscape ([#1487](https://github.com/sruja-ai/sruja/issues/1487)) ([70b6bb7](https://github.com/sruja-ai/sruja/commit/70b6bb78fea3dceb2dd9986f27396a22180703a5))
* **editor:** preserve title space and update post-merge browser checks ([eb929da](https://github.com/sruja-ai/sruja/commit/eb929da6ff907275b275ba0c31eab25d7c3479a4))
* **server:** run the EMFILE card test without a shell ([#1547](https://github.com/sruja-ai/sruja/issues/1547)) ([f53928c](https://github.com/sruja-ai/sruja/commit/f53928cdfee45701f606bd23e19ee2cf8fd09426))
* **showcase:** make public pages inspectable, Unicode-safe, script-free, and credit-confirmed ([#1554](https://github.com/sruja-ai/sruja/issues/1554)) ([0436072](https://github.com/sruja-ai/sruja/commit/0436072d72e530173de48ee044cb53cb88dfe26b))
* **showcase:** move public diagram URLs to /d/ prefix ([#1556](https://github.com/sruja-ai/sruja/issues/1556)) ([a535253](https://github.com/sruja-ai/sruja/commit/a535253c5e013cff9bcbdb811416bd26f7305711))
* **smoke:** step back through the Context tab in the review properties walk ([#1569](https://github.com/sruja-ai/sruja/issues/1569)) ([0ffa37c](https://github.com/sruja-ai/sruja/commit/0ffa37c2df389d82aa2a7c5e8ca752ac7678fc06))
* **smoke:** step through the Context tab in the keyboard review walk ([#1568](https://github.com/sruja-ai/sruja/issues/1568)) ([4f57b2a](https://github.com/sruja-ai/sruja/commit/4f57b2a1cda14583f9387044e287d6ee7bd774e7))

## [0.27.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.26.1...sruja-v0.27.0) (2027-01-01)


### Features

* **collaboration:** let one approved reader control a live drawing ([#1448](https://github.com/sruja-ai/sruja/issues/1448)) ([49704a8](https://github.com/sruja-ai/sruja/commit/49704a8bef2b938b09d3e15549cbf777a9f6646d))
* **editor:** hand off live control and review edits before saving ([#1449](https://github.com/sruja-ai/sruja/issues/1449)) ([531e236](https://github.com/sruja-ai/sruja/commit/531e23665926db5a0ac3b863ec5baec8717fdbf8))
* **flows:** link product requirements to implementation scenes and export animated briefs ([#1462](https://github.com/sruja-ai/sruja/issues/1462)) ([7c2538e](https://github.com/sruja-ai/sruja/commit/7c2538eb01384e437e05131891a9af67ff0ea325))
* review architecture evidence, track target plans and recover offline edits ([#1467](https://github.com/sruja-ai/sruja/issues/1467)) ([c45dcb5](https://github.com/sruja-ai/sruja/commit/c45dcb507ae925139eb8f4503b93d638f2af856e))
* **review:** explain technical words in review questions ([#1458](https://github.com/sruja-ai/sruja/issues/1458)) ([0e410d8](https://github.com/sruja-ai/sruja/commit/0e410d8e71972c2f39bec8d98013d4681af25cbd))
* **share:** invite external viewers to a restricted drawing ([#1469](https://github.com/sruja-ai/sruja/issues/1469)) ([f9c51ff](https://github.com/sruja-ai/sruja/commit/f9c51ff4eb4276cf4fc02801481f66fce704c98e))


### Bug Fixes

* **canvas:** keep Fit all clear of zoom controls on phones ([#1457](https://github.com/sruja-ai/sruja/issues/1457)) ([a865d67](https://github.com/sruja-ai/sruja/commit/a865d674608b5c17dc2a6d1723488782dd55ddcf))
* **canvas:** keep Fit all reachable beside Review in landscape ([#1461](https://github.com/sruja-ai/sruja/issues/1461)) ([20cd956](https://github.com/sruja-ai/sruja/commit/20cd9564060a7317899ac2cffba80ccaef626828))
* **canvas:** keep focus controls and connection labels clear of overlays ([#1459](https://github.com/sruja-ai/sruja/issues/1459)) ([ab6c552](https://github.com/sruja-ai/sruja/commit/ab6c5525279090b734ee8bf842c8fe34cab6008f))
* **canvas:** keep recording and comparison controls clear of floating Review ([#1464](https://github.com/sruja-ai/sruja/issues/1464)) ([7e9e427](https://github.com/sruja-ai/sruja/commit/7e9e427b64206b2a25fdfd461d3904a19555d081))
* **canvas:** leave room for zoom when the landscape status bar wraps ([#1463](https://github.com/sruja-ai/sruja/issues/1463)) ([277c7ff](https://github.com/sruja-ai/sruja/commit/277c7ff16816a3ae53c9f0dc71c7daec418d7524))
* **canvas:** show full block names in clear space at low zoom ([#1441](https://github.com/sruja-ai/sruja/issues/1441)) ([48e9f57](https://github.com/sruja-ai/sruja/commit/48e9f579084aca02dbd37103c4783d05081b316f)), refs [#1406](https://github.com/sruja-ai/sruja/issues/1406)
* **editor:** clear false draft status after publishing live edits ([#1466](https://github.com/sruja-ai/sruja/issues/1466)) ([bbc8e17](https://github.com/sruja-ai/sruja/commit/bbc8e17ee1a44a8fc2aeaad297736add3eb1aab7))
* **editor:** keep the drawing and toolbar usable when switching right panels ([#1453](https://github.com/sruja-ai/sruja/issues/1453)) ([6c10d5f](https://github.com/sruja-ai/sruja/commit/6c10d5f112fa1bb95c014d31ab52a1f92c853e08))
* **examples:** open an unambiguous block link without a diagram ID ([#1443](https://github.com/sruja-ai/sruja/issues/1443)) ([707bd34](https://github.com/sruja-ai/sruja/commit/707bd3443ff5a2e1438c91a6ff8dab629758dfd7))
* **export:** keep Animated SVG on one line, say when its preview loads, and keep actions in sight on phones ([#1451](https://github.com/sruja-ai/sruja/issues/1451)) ([37fa673](https://github.com/sruja-ai/sruja/commit/37fa6730bcb744e19ea0d496eeb53790aa76fc2f))
* **onboarding:** theme the deployment check, keep the four starts on one row, and translate the drawing chat ([#1452](https://github.com/sruja-ai/sruja/issues/1452)) ([809dab7](https://github.com/sruja-ai/sruja/commit/809dab7e0575b079b33352a701ea957ec2ab7154))
* **overview:** preserve context map zoom and touch selection while scrolling ([#1444](https://github.com/sruja-ai/sruja/issues/1444)) ([1a40ac2](https://github.com/sruja-ai/sruja/commit/1a40ac24ef9d1b669b0be1753977d57b2d5c02b0))
* **review:** align proposal risk wording and shorten journey counts on phones ([#1456](https://github.com/sruja-ai/sruja/issues/1456)) ([4abb4dc](https://github.com/sruja-ai/sruja/commit/4abb4dca12d3f213d25ef7c9a56fc6c537fe458c))
* **review:** distinguish parallel requests in timeout advice ([#1442](https://github.com/sruja-ai/sruja/issues/1442)) ([bd93567](https://github.com/sruja-ai/sruja/commit/bd935677ae4dd6034908df25ce193813ff707e52))
* **review:** distinguish parallel requests in timeout advice without losing saved answers ([bd93567](https://github.com/sruja-ai/sruja/commit/bd935677ae4dd6034908df25ce193813ff707e52))
* **review:** let Escape clear the canvas highlight from a finding ([#1455](https://github.com/sruja-ai/sruja/issues/1455)) ([f6b93d8](https://github.com/sruja-ai/sruja/commit/f6b93d84da39deacf6c15752180356c96de53330))
* **site:** show the full checkout playback and review in smaller WebP screenshots ([#1445](https://github.com/sruja-ai/sruja/issues/1445)) ([a28f3a5](https://github.com/sruja-ai/sruja/commit/a28f3a51898b726aef4f262c54e7c0aee67186f6))
* **startup:** offer troubleshooting and a review checklist when loading stalls ([#1465](https://github.com/sruja-ai/sruja/issues/1465)) ([65da0dd](https://github.com/sruja-ai/sruja/commit/65da0dda41f7fa835de19a15ae3536d40460a700))


### Performance Improvements

* **editor:** defer Firebase and example packs in the Library ([#1454](https://github.com/sruja-ai/sruja/issues/1454)) ([6963025](https://github.com/sruja-ai/sruja/commit/696302552843dc2bae83362540293fbc6aabe046))
* **editor:** keep the cold editor below 500 KB gzip ([#1447](https://github.com/sruja-ai/sruja/issues/1447)) ([2650cc5](https://github.com/sruja-ai/sruja/commit/2650cc518e6b1c2d51dfa58b68ed4f4cb32e27f5)), refs [#846](https://github.com/sruja-ai/sruja/issues/846)

## [0.26.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.26.0...sruja-v0.26.1) (2027-01-01)


### Bug Fixes

* **assistant:** clarify what Ask AI sends and keep follow-ups in view ([#1438](https://github.com/sruja-ai/sruja/issues/1438)) ([4a64c88](https://github.com/sruja-ai/sruja/commit/4a64c8874a4f7ece2afc4baeeb1f8d1c00502d6d))

## [0.26.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.25.1...sruja-v0.26.0) (2027-01-01)


### Features

* **export:** animated SVG of a scenario on a shared timeline ([#1433](https://github.com/sruja-ai/sruja/issues/1433)) ([92331c9](https://github.com/sruja-ai/sruja/commit/92331c9da66d3b334f8739ebbdd9b1977469534c))
* **playback:** add the shared scenario timeline, travel curves and route sampler ([#1425](https://github.com/sruja-ai/sruja/issues/1425)) ([6a9da72](https://github.com/sruja-ai/sruja/commit/6a9da72417db18370723bf63d878135fc43ea472))


### Bug Fixes

* **canvas:** keep connection labels clear of block badges ([#1431](https://github.com/sruja-ai/sruja/issues/1431)) ([d42ddb9](https://github.com/sruja-ai/sruja/commit/d42ddb98cfdfe0ed29ab21a89eafb1bd4d21cc0e))
* **check:** keep the selected deployment risk visible in Review ([#1423](https://github.com/sruja-ai/sruja/issues/1423)) ([943a258](https://github.com/sruja-ai/sruja/commit/943a25817965b260e277cbf8ebf3b6197fb890af))
* **onboarding:** give the blank canvas three clear routes and a same-tab deployment check ([55886db](https://github.com/sruja-ai/sruja/commit/55886dbcedc5bb3f8f1107aa35b88f3fcfedd698)), refs [#1407](https://github.com/sruja-ai/sruja/issues/1407)
* **onboarding:** simplify the blank canvas and open deployment checks in the same tab ([#1428](https://github.com/sruja-ai/sruja/issues/1428)) ([55886db](https://github.com/sruja-ai/sruja/commit/55886dbcedc5bb3f8f1107aa35b88f3fcfedd698))
* **overview:** label traced paths as not recorded in key journeys ([#1434](https://github.com/sruja-ai/sruja/issues/1434)) ([7bb2c82](https://github.com/sruja-ai/sruja/commit/7bb2c82b196bd44c486e6a4c9c77846db1c0c840))
* **review:** count distinct blockers and affected places in proposal previews ([#1426](https://github.com/sruja-ai/sruja/issues/1426)) ([eefbef7](https://github.com/sruja-ai/sruja/commit/eefbef7b03f160b7c38148b9697b239e50d1ce84))
* **review:** count distinct blockers and places in proposal summaries ([#1403](https://github.com/sruja-ai/sruja/issues/1403)) ([eefbef7](https://github.com/sruja-ai/sruja/commit/eefbef7b03f160b7c38148b9697b239e50d1ce84))

## [0.25.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.25.0...sruja-v0.25.1) (2026-12-31)


### Bug Fixes

* **properties:** keep focus on Review after applying a block type ([#1401](https://github.com/sruja-ai/sruja/issues/1401)) ([ce5fd43](https://github.com/sruja-ai/sruja/commit/ce5fd43dfe782f0348ba8b02c865f9e833f6c606))

## [0.25.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.24.1...sruja-v0.25.0) (2026-12-31)


### Features

* **canvas:** preview one proposed reroute on the drawing and apply it as one undoable edit ([#1373](https://github.com/sruja-ai/sruja/issues/1373)) ([fa27fc1](https://github.com/sruja-ai/sruja/commit/fa27fc1711ae53eff08de32785c09a43f5e880b5)), refs [#1382](https://github.com/sruja-ai/sruja/issues/1382)
* **onboarding:** check deployment risks or draft a diagram from a brief ([#1374](https://github.com/sruja-ai/sruja/issues/1374)) ([42b083e](https://github.com/sruja-ai/sruja/commit/42b083e7e993768385d4c86d0accf010fe85091c)), refs [#1302](https://github.com/sruja-ai/sruja/issues/1302)


### Bug Fixes

* **browser:** fit phone actions with wider fonts and wait for link details ([#1397](https://github.com/sruja-ai/sruja/issues/1397)) ([817910c](https://github.com/sruja-ai/sruja/commit/817910caa4c592033bc8705b6acb75c4e3649fb5))
* **browser:** keep diagram titles and onboarding actions reachable ([#1383](https://github.com/sruja-ai/sruja/issues/1383)) ([b873462](https://github.com/sruja-ai/sruja/commit/b873462149d52aa6259cd8c71c94f15d86f0c581))
* **drawing:** clear departing account chats, clarify privacy, and add preflight ([#1380](https://github.com/sruja-ai/sruja/issues/1380)) ([be4e6e4](https://github.com/sruja-ai/sruja/commit/be4e6e491bce163c266eaf4865dfb7a6bae8b4f0))

## [0.24.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.24.0...sruja-v0.24.1) (2026-12-31)


### Bug Fixes

* **agents:** preserve concurrent actions and reply direction in copied scenarios ([#1365](https://github.com/sruja-ai/sruja/issues/1365)) ([f2b2fff](https://github.com/sruja-ai/sruja/commit/f2b2fff49167d74eb6cdb1004aad6f10ecb9d6ed))
* **cli:** distinguish incomplete source reviews from scans with no matches ([#1368](https://github.com/sruja-ai/sruja/issues/1368)) ([e8e759c](https://github.com/sruja-ai/sruja/commit/e8e759cb7811a0f9556d7022c6a471b76e17dabd))
* **cli:** keep mapped source checks working in large Git repositories ([#1367](https://github.com/sruja-ai/sruja/issues/1367)) ([0d71bdf](https://github.com/sruja-ai/sruja/commit/0d71bdf0045355867767da72d813f66a9c5bf782))
* **flows:** preserve parallel step order when recording the next caller ([#1364](https://github.com/sruja-ai/sruja/issues/1364)) ([7a94d48](https://github.com/sruja-ai/sruja/commit/7a94d4872cb5791bc99e93d9a6c33c3e0e782860))
* **flows:** separate Copy context from duplication and keep hints clear of controls ([#1369](https://github.com/sruja-ai/sruja/issues/1369)) ([fc35ad1](https://github.com/sruja-ai/sruja/commit/fc35ad197e0f3f10da5dd2e42c2c6fb16d17a4c5)), refs [#1362](https://github.com/sruja-ai/sruja/issues/1362)
* **model:** reopen confirmed relationships when a connection moves ([#1366](https://github.com/sruja-ai/sruja/issues/1366)) ([001161b](https://github.com/sruja-ai/sruja/commit/001161bb1bf9fcb4c32519c631d0ec619e758071)), refs [#1361](https://github.com/sruja-ai/sruja/issues/1361)
* **playback:** show the payment callback arriving from the gateway ([#1363](https://github.com/sruja-ai/sruja/issues/1363)) ([31300cf](https://github.com/sruja-ai/sruja/commit/31300cfe38406582101a25fa24cea8b1fed17395))

## [0.24.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.23.0...sruja-v0.24.0) (2026-12-30)


### Features

* **mcp:** ask for one decision on the connection permission page ([#1352](https://github.com/sruja-ai/sruja/issues/1352)) ([5d84d02](https://github.com/sruja-ai/sruja/commit/5d84d0281317bfb5e0d1465e5a72237b1c0a01f4))
* **plugins:** add Gemini CLI extension build target ([#1343](https://github.com/sruja-ai/sruja/issues/1343)) ([d0f0f83](https://github.com/sruja-ai/sruja/commit/d0f0f830bcd00850c37b1f85005c4b1d6c5c9c5b))


### Bug Fixes

* **mcp:** bind omitted resource to the Sruja ChatGPT client only ([#1350](https://github.com/sruja-ai/sruja/issues/1350)) ([0a23228](https://github.com/sruja-ai/sruja/commit/0a2322864dd988e21fb67ee8ed936c8337187ee8))
* **mcp:** explain when a connection has no diagram selected ([#1349](https://github.com/sruja-ai/sruja/issues/1349)) ([5b7e8e9](https://github.com/sruja-ai/sruja/commit/5b7e8e9499a646ea58ec7e20018773ebdbfc1b8b))
* **release:** upload signed CLI assets before publishing immutable releases ([#1353](https://github.com/sruja-ai/sruja/issues/1353)) ([c7cc5af](https://github.com/sruja-ai/sruja/commit/c7cc5af086be4525e6c9a6dfd8f55ff624fe3129))


### Performance Improvements

* **editor:** reduce cold downloads and restore startup budgets ([#1351](https://github.com/sruja-ai/sruja/issues/1351)) ([85d6050](https://github.com/sruja-ai/sruja/commit/85d60503786f8a89a30a704c2d26dc42a51b9b8b))

## [0.23.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.22.0...sruja-v0.23.0) (2026-12-30)


### Features

* **cli:** compare confirmed retry settings across mapped revisions ([#1322](https://github.com/sruja-ai/sruja/issues/1322)) ([7108a38](https://github.com/sruja-ai/sruja/commit/7108a3830308b60375ad747efb54e529c7ff8aac))
* **library:** show examples beside local diagrams on wide screens ([#1315](https://github.com/sruja-ai/sruja/issues/1315)) ([260fb1f](https://github.com/sruja-ai/sruja/commit/260fb1f1ad4411ef38bddf2c7f3666d9d99e181b))
* **mcp:** accept the exact OpenAI OAuth callback in registration and consent ([#1333](https://github.com/sruja-ai/sruja/issues/1333)) ([56355d4](https://github.com/sruja-ai/sruja/commit/56355d499e4462c675bfa22271fa36d64f25deb8))
* **mcp:** serve the hosted connector from mcp.sruja.ai ([#1337](https://github.com/sruja-ai/sruja/issues/1337)) ([21b0ff1](https://github.com/sruja-ai/sruja/commit/21b0ff118967ebd83c0de26f9ce062cd4f5bad36))
* **mcp:** try selected sample diagrams and private proposals without an account ([#1340](https://github.com/sruja-ai/sruja/issues/1340)) ([4e53e12](https://github.com/sruja-ai/sruja/commit/4e53e12b9034f65d92dca35a88e3fd5b71029416))


### Bug Fixes

* **canvas:** show an exit for focused review connections ([#1321](https://github.com/sruja-ai/sruja/issues/1321)) ([8f4c6e9](https://github.com/sruja-ai/sruja/commit/8f4c6e90fea0a9360964e83ac6a9f0abd54ada63))
* **history:** identify versions and show what a restore will do ([#1335](https://github.com/sruja-ai/sruja/issues/1335)) ([5c1c91d](https://github.com/sruja-ai/sruja/commit/5c1c91dcd8e1db03bb4c717f1808439cfac97dc2))
* **import:** preserve both directions of Mermaid connections ([#1326](https://github.com/sruja-ai/sruja/issues/1326)) ([9dba8ea](https://github.com/sruja-ai/sruja/commit/9dba8ea804e755f30da95b0cb1175e9df42546cc))
* **import:** retain distinct Mermaid labels on repeated connections ([#1324](https://github.com/sruja-ai/sruja/issues/1324)) ([723e394](https://github.com/sruja-ai/sruja/commit/723e394ace37e46dd3c1cbe0cbc786bb2281fbe6)), refs [#1312](https://github.com/sruja-ai/sruja/issues/1312)
* **import:** stop losing Mermaid arrows with semicolons, edge ids or unspaced labels ([#1334](https://github.com/sruja-ai/sruja/issues/1334)) ([ecb2857](https://github.com/sruja-ai/sruja/commit/ecb285748e0721e46fa5ca4c60bcaf58ee958aaa))
* **mcp:** allow the exact ChatGPT callback assigned to Sruja ([#1348](https://github.com/sruja-ai/sruja/issues/1348)) ([8aed2b5](https://github.com/sruja-ai/sruja/commit/8aed2b5ac8ba97ca8958b215fd5328ebe5d01b6d))
* **mcp:** limit tool calls per account so hosted Claude users do not share one limit ([#1336](https://github.com/sruja-ai/sruja/issues/1336)) ([69b874d](https://github.com/sruja-ai/sruja/commit/69b874dd8b180b1b56cdf60dcbc72f41c7b33208))
* **mcp:** open AI drafts with a readable diagram and optional review marks ([#1347](https://github.com/sruja-ai/sruja/issues/1347)) ([18fcd6c](https://github.com/sruja-ai/sruja/commit/18fcd6c5cc169b2f10bb0a4c8938de6f478f90af))
* **mcp:** open review links with trailing punctuation and explain damaged ones ([#1345](https://github.com/sruja-ai/sruja/issues/1345)) ([ae99241](https://github.com/sruja-ai/sruja/commit/ae99241ea1639e28689e13dd6e616ffa33e761a5))
* **mcp:** recheck related diagrams before keeping a proposal ([#1342](https://github.com/sruja-ai/sruja/issues/1342)) ([936b1c7](https://github.com/sruja-ai/sruja/commit/936b1c75308c0b5c5290b110c1a53fd240fbfbb5)), refs [#1300](https://github.com/sruja-ai/sruja/issues/1300)
* **mcp:** recheck the diagram and its policy before keeping a proposal ([#1329](https://github.com/sruja-ai/sruja/issues/1329)) ([127ec70](https://github.com/sruja-ai/sruja/commit/127ec7078677f873b0e40313319427d4339b5ea8))
* **review:** guide a first sketch from a block name to type-specific checks ([#1320](https://github.com/sruja-ai/sruja/issues/1320)) ([9ba273c](https://github.com/sruja-ai/sruja/commit/9ba273c3c49ec3b66c8da368e114bf31e1d6bca6)), refs [#848](https://github.com/sruja-ai/sruja/issues/848)
* **server:** answer a live team link and a missing id the same to a bare delete or put ([#1330](https://github.com/sruja-ai/sruja/issues/1330)) ([e944d64](https://github.com/sruja-ai/sruja/commit/e944d64c728b54d3420300a834f2e5e3ec2b7225)), refs [#1059](https://github.com/sruja-ai/sruja/issues/1059)
* **server:** limit team reads per account ([#1332](https://github.com/sruja-ai/sruja/issues/1332)) ([9c4ce5d](https://github.com/sruja-ai/sruja/commit/9c4ce5d834c4aedadfb4df584330da8c9ee05295))
* **server:** trust only the current Google address and refuse old sign-ins in My links ([#1331](https://github.com/sruja-ai/sruja/issues/1331)) ([25ec9b1](https://github.com/sruja-ai/sruja/commit/25ec9b1496b1e2ea93177e32a98912511d24c12f))

## [0.22.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.21.0...sruja-v0.22.0) (2026-12-30)


### Features

* **agents:** reference accepted architecture decisions in proposal previews ([#1306](https://github.com/sruja-ai/sruja/issues/1306)) ([beba532](https://github.com/sruja-ai/sruja/commit/beba532ea194db48ef31b74bd494a860ed698966))
* **agents:** trace impact across explicitly linked systems in one file ([#1307](https://github.com/sruja-ai/sruja/issues/1307)) ([d36ebac](https://github.com/sruja-ai/sruja/commit/d36ebac08be9f381b1fdd4ede65237acb7b91349))
* **site:** add architecture guides and show system context before playback ([#1309](https://github.com/sruja-ai/sruja/issues/1309)) ([a99a522](https://github.com/sruja-ai/sruja/commit/a99a5228c689ba1fe33048287478e9685782ea3c))

## [0.21.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.20.0...sruja-v0.21.0) (2026-12-30)


### Features

* **editor:** ask AI beside the canvas and review architecture proposals ([#1291](https://github.com/sruja-ai/sruja/issues/1291)) ([05659e1](https://github.com/sruja-ai/sruja/commit/05659e1ab1f021349d443ac435a5d680bf62bb90))
* **editor:** connect existing coding agents to architecture proposals and human review ([#1295](https://github.com/sruja-ai/sruja/issues/1295)) ([92bf5f4](https://github.com/sruja-ai/sruja/commit/92bf5f49182eae71e60b2567a5f9b79390d174cb))
* **site:** link the Slack invite and LinkedIn page from the footer ([#1290](https://github.com/sruja-ai/sruja/issues/1290)) ([49f47f8](https://github.com/sruja-ai/sruja/commit/49f47f86d3a8b8b40fac719b0805761068fd4587))
* **site:** show the Review panel, keep the CTA on mobile, and add proof signals ([#1293](https://github.com/sruja-ai/sruja/issues/1293)) ([ca8dd02](https://github.com/sruja-ai/sruja/commit/ca8dd029714d07966561c7628cf88890613e1980))


### Bug Fixes

* **editor:** prevent Ask AI from crowding the diagram header ([#1294](https://github.com/sruja-ai/sruja/issues/1294)) ([e580360](https://github.com/sruja-ai/sruja/commit/e580360272452671817995ea29eb64978db2a6d5))
* **mcp:** explain queue-to-consumer direction in drawing tools ([#1284](https://github.com/sruja-ai/sruja/issues/1284)) ([0510035](https://github.com/sruja-ai/sruja/commit/0510035c50116d014e5e81ee63f55c0b27387bbc))
* **mcp:** recover timed-out logins without a local launcher ([#1289](https://github.com/sruja-ai/sruja/issues/1289)) ([e254806](https://github.com/sruja-ai/sruja/commit/e254806bd8a16ad4e10b78c48ac472e3ac92dfc7))
* **server:** refuse a limited request whose count lost to Firestore contention ([#1286](https://github.com/sruja-ai/sruja/issues/1286)) ([11d25d4](https://github.com/sruja-ai/sruja/commit/11d25d4ba51e83e71613fb2f014039fb297ddc7f)), refs [#995](https://github.com/sruja-ai/sruja/issues/995)
* **server:** refuse an account's feedback, review, notice and access requests when the limiter cannot count ([#1287](https://github.com/sruja-ai/sruja/issues/1287)) ([0939efd](https://github.com/sruja-ai/sruja/commit/0939efdc7b83324a0ae211641b2f469977810b73)), refs [#995](https://github.com/sruja-ai/sruja/issues/995)

## [0.20.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.19.1...sruja-v0.20.0) (2026-12-30)


### Features

* **canvas:** explain conflicting database access decisions on edges ([#1125](https://github.com/sruja-ai/sruja/issues/1125)) ([#1266](https://github.com/sruja-ai/sruja/issues/1266)) ([ecf0abc](https://github.com/sruja-ai/sruja/commit/ecf0abcfa00a66353650924072ba893fb14a2455))
* **mcp:** connect coding agents to architecture context and human-reviewed drafts ([#1279](https://github.com/sruja-ai/sruja/issues/1279)) ([ad67fac](https://github.com/sruja-ai/sruja/commit/ad67facba7664e1c5522d168bd0c8f639ddb592a))
* **palette:** announce how many blocks match a catalogue search ([#1276](https://github.com/sruja-ai/sruja/issues/1276)) ([ddf4cd5](https://github.com/sruja-ai/sruja/commit/ddf4cd57bebda47804a7cc066892601b19a7088f))
* **site:** guide visitors through a first review in the browser ([#1273](https://github.com/sruja-ai/sruja/issues/1273)) ([59452da](https://github.com/sruja-ai/sruja/commit/59452da18460039b5902187c9ddf4013b9f38661))


### Bug Fixes

* **canvas:** put Add a block first on the empty canvas and make the sample one route ([#848](https://github.com/sruja-ai/sruja/issues/848)) ([a96ee69](https://github.com/sruja-ai/sruja/commit/a96ee697342a633a4b11563393bb2b0b611fda32))
* **editor:** keep the More sheet compact with connector actions under Advanced tools ([#1280](https://github.com/sruja-ai/sruja/issues/1280)) ([2b3e711](https://github.com/sruja-ai/sruja/commit/2b3e7115e7f3c3e36a992d059bcc2042294de4f5))
* **editor:** reduce wrapping in expanded More menu and verify link focus ([#1281](https://github.com/sruja-ai/sruja/issues/1281)) ([47ee6f5](https://github.com/sruja-ai/sruja/commit/47ee6f521cff35da8cca38b5a8a3fc815c30bfba))
* **nav:** draw All systems like its neighbouring links so the Questions count is the one active cue ([eaf913b](https://github.com/sruja-ai/sruja/commit/eaf913b7341ee41edeb03c4d98253372443db406))
* **review:** use singular diagram in Applied policy filter ([#1277](https://github.com/sruja-ai/sruja/issues/1277)) ([ec87183](https://github.com/sruja-ai/sruja/commit/ec87183af1cff7af4a3ad63f6dd9c74e3c99179f))

## [0.19.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.19.0...sruja-v0.19.1) (2026-12-29)


### Bug Fixes

* **cli:** ship the npm README and runnable checkout examples ([#1267](https://github.com/sruja-ai/sruja/issues/1267)) ([7021cc4](https://github.com/sruja-ai/sruja/commit/7021cc4aa767b97fc37e15fcffaf331366053100))

## [0.19.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.18.0...sruja-v0.19.0) (2026-12-29)


### Features

* **ai:** add optional browser sign-in and diagram questions with OpenRouter ([#1256](https://github.com/sruja-ai/sruja/issues/1256)) ([8735942](https://github.com/sruja-ai/sruja/commit/87359421b822af301d61d042b236fcaacfbbf76d))
* **canvas:** add draggable edges, 4-side ports, snap guides, and quick toolbar ([#1257](https://github.com/sruja-ai/sruja/issues/1257)) ([f4890a1](https://github.com/sruja-ai/sruja/commit/f4890a17ced18208d6d82ac21abdb1689b550430))
* **cli:** support Node LTS and publish signed releases to npm with OIDC ([#1265](https://github.com/sruja-ai/sruja/issues/1265)) ([9e129d6](https://github.com/sruja-ai/sruja/commit/9e129d65cb3ba7a730b98c11d82e312d1954219a))
* **decisions:** make an accepted database access decision checkable ([#1124](https://github.com/sruja-ai/sruja/issues/1124)) ([#1261](https://github.com/sruja-ai/sruja/issues/1261)) ([1593dec](https://github.com/sruja-ai/sruja/commit/1593dec43bed18e1f6faa5c43ad88c7d0a659b47))
* **mcp:** connect agents to one approved diagram through browser sign-in ([#1255](https://github.com/sruja-ai/sruja/issues/1255)) ([efb3af3](https://github.com/sruja-ai/sruja/commit/efb3af3ea1b05362cead1a6600b0fa8c6fc5925a))


### Bug Fixes

* **canvas:** keep connection handles clear of block selection and drill-down targets ([#1264](https://github.com/sruja-ai/sruja/issues/1264)) ([91af94e](https://github.com/sruja-ai/sruja/commit/91af94e236395b5e5cd7e6bbab1a16d4b8ed5796))
* **search:** match uppercase letters decoded from runbook URLs ([#1260](https://github.com/sruja-ai/sruja/issues/1260)) ([ca6ed6c](https://github.com/sruja-ai/sruja/commit/ca6ed6c0f69179ccbb57c760d9f96f6bd29ca146))
* **ui:** keep More compact by folding optional AI into Advanced tools ([#1258](https://github.com/sruja-ai/sruja/issues/1258)) ([ebb40f5](https://github.com/sruja-ai/sruja/commit/ebb40f5550d149db94f51b0585303571088737f6))


### Performance Improvements

* **editor:** preload local tools selectively and cap cold downloads at 520 KB ([#1263](https://github.com/sruja-ai/sruja/issues/1263)) ([142b7cf](https://github.com/sruja-ai/sruja/commit/142b7cfd8adfbf3f810b81f6dcf7c1421b6b563b))

## [0.18.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.17.1...sruja-v0.18.0) (2026-12-29)


### Features

* **canvas:** connect by asking which block; accept a drop anywhere on a block ([#1227](https://github.com/sruja-ai/sruja/issues/1227)) ([901b88d](https://github.com/sruja-ai/sruja/commit/901b88de7e5495136e662920bafc7e50498fa4a8))
* **canvas:** inspect direct connections from a focused block ([#1215](https://github.com/sruja-ai/sruja/issues/1215)) ([4660a14](https://github.com/sruja-ai/sruja/commit/4660a14fde23655003a04725ccd7479eb37c1bf2))
* **canvas:** name blocks before placing them and choose a type later ([#1250](https://github.com/sruja-ai/sruja/issues/1250)) ([c09b0ef](https://github.com/sruja-ai/sruja/commit/c09b0ef0a2f6a05f0173df507ff6b29e149bd453))
* **model:** preview direct database access against an accepted decision ([#1214](https://github.com/sruja-ai/sruja/issues/1214)) ([bbe1ca3](https://github.com/sruja-ai/sruja/commit/bbe1ca363ef09a92db48df2d73891afc1c5e9218))
* **share:** add people inline in Share and show who has access ([#1207](https://github.com/sruja-ai/sruja/issues/1207)) ([9a8d6e4](https://github.com/sruja-ai/sruja/commit/9a8d6e4fed717ea8854f7f5917c4d96fc8693e4a))


### Bug Fixes

* **a11y:** make QuickAdd results selectable without nested buttons ([#1226](https://github.com/sruja-ai/sruja/issues/1226)) ([b6826e4](https://github.com/sruja-ai/sruja/commit/b6826e48db38c9a40d110fc6956689e27d9dc969))
* **canvas:** keep nested headers and band labels clear at low zoom ([#1205](https://github.com/sruja-ai/sruja/issues/1205)) ([32f84f4](https://github.com/sruja-ai/sruja/commit/32f84f40ba101105ef6d78cec52ce44a2b445297)), refs [#974](https://github.com/sruja-ai/sruja/issues/974)
* **canvas:** make a drawing's first fit one move, with its top clear of the head of the canvas ([#1212](https://github.com/sruja-ai/sruja/issues/1212)) ([6002c64](https://github.com/sruja-ai/sruja/commit/6002c64a071e7e65123f2de177fdba7b39448713)), refs [#974](https://github.com/sruja-ai/sruja/issues/974)
* **cli:** bundle locked dependencies and verify offline installs ([#1236](https://github.com/sruja-ai/sruja/issues/1236)) ([40691c3](https://github.com/sruja-ai/sruja/commit/40691c325f63147f16e6689028c31efb93fc0bc9))
* **cli:** disclose unread project links in architecture context ([#1209](https://github.com/sruja-ai/sruja/issues/1209)) ([61df402](https://github.com/sruja-ai/sruja/commit/61df4027269fd0d90b8356a89ca3d2cb140f0f14)), refs [#1130](https://github.com/sruja-ai/sruja/issues/1130)
* **history:** flag layout and comment changes in full timeline revisions ([#1210](https://github.com/sruja-ai/sruja/issues/1210)) ([ba2c6eb](https://github.com/sruja-ai/sruja/commit/ba2c6eb247da723dc8e62f6dcdf135208e2c5fcf))
* **import:** skip empty normalized block names in Backstage matching ([#1235](https://github.com/sruja-ai/sruja/issues/1235)) ([4c853f4](https://github.com/sruja-ai/sruja/commit/4c853f44108baf0b18777713fbb31074981761b3))
* **more:** call the theme section Theme rather than View ([61e0c54](https://github.com/sruja-ai/sruja/commit/61e0c54e06fba0db42ab657cf7bfba081df6faa8))
* **player:** say "1 step" for a scenario with a single step ([#1237](https://github.com/sruja-ai/sruja/issues/1237)) ([5dabc4d](https://github.com/sruja-ai/sruja/commit/5dabc4df32e8296fc5646cb354660f9194ec7c55))
* **review:** guide the first connection and label selected endpoints on phones ([#1252](https://github.com/sruja-ai/sruja/issues/1252)) ([473e65f](https://github.com/sruja-ai/sruja/commit/473e65f5eebe23658eebe80b00806cb42a8a3526))
* **review:** reveal phone diagram jumps and clarify retry guidance ([#1253](https://github.com/sruja-ai/sruja/issues/1253)) ([d61e483](https://github.com/sruja-ai/sruja/commit/d61e483ff5668ab4b40b6cedc8a208bc9e74ac64))
* **server:** bound the dependants query to live links ([#1242](https://github.com/sruja-ai/sruja/issues/1242)) ([e33abb3](https://github.com/sruja-ai/sruja/commit/e33abb3cc792a078b7c178e2d7bbbcb1993ec484))
* **server:** bound Turnstile check with timeout and optional hostname match ([#1241](https://github.com/sruja-ai/sruja/issues/1241)) ([2585dcc](https://github.com/sruja-ai/sruja/commit/2585dcc1fc4e009cf5aa17d58e67bc0c56853a21))
* **skill:** never report a successful MCP capability probe without running it ([#1243](https://github.com/sruja-ai/sruja/issues/1243)) ([e8f3fad](https://github.com/sruja-ai/sruja/commit/e8f3fad867d9b7410eddc4b900aba26a2a913d59))

## [0.17.1](https://github.com/sruja-ai/sruja/compare/sruja-v0.17.0...sruja-v0.17.1) (2026-12-28)


### Bug Fixes

* **review:** label the copy action and wrap narrow review cards ([#1197](https://github.com/sruja-ai/sruja/issues/1197)) ([c9d87f6](https://github.com/sruja-ai/sruja/commit/c9d87f62df419ce39d48735042116071d104ca11)), refs [#977](https://github.com/sruja-ai/sruja/issues/977)
* **site:** address sruja.ai UI/UX critique across home, checklist, nav, startup, and player ([#1203](https://github.com/sruja-ai/sruja/issues/1203)) ([d49942b](https://github.com/sruja-ai/sruja/commit/d49942bb087992bf9a84c09f4d7cefafde47ece1))

## [0.17.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.16.0...sruja-v0.17.0) (2026-12-28)


### Features

* add nine animated architecture examples to the site and editor ([#1186](https://github.com/sruja-ai/sruja/issues/1186)) ([71a0e18](https://github.com/sruja-ai/sruja/commit/71a0e1810f2dceeb746b05eeb4154220801203a2))
* **agents:** ask Codex about a canvas selection and review proposed edits ([#1179](https://github.com/sruja-ai/sruja/issues/1179)) ([ee6c34d](https://github.com/sruja-ai/sruja/commit/ee6c34db20dfbef139d58abb526d84803b89d36f))
* **canvas:** add a clear exit for single-block focus ([#1067](https://github.com/sruja-ai/sruja/issues/1067)) ([6d5ea48](https://github.com/sruja-ai/sruja/commit/6d5ea48481921760496c05275245365351e9a3a9)), refs [#978](https://github.com/sruja-ai/sruja/issues/978)
* **canvas:** open diagrams clean and show review marks on request ([#1147](https://github.com/sruja-ai/sruja/issues/1147)) ([ebf1583](https://github.com/sruja-ai/sruja/commit/ebf1583e7eff3667e21a230bfcfa3c3b5d1ad9d1))
* **collaboration:** show everyone in the live session who is watching ([#1190](https://github.com/sruja-ai/sruja/issues/1190)) ([338df8e](https://github.com/sruja-ai/sruja/commit/338df8e1944579508b0a15c5f7691ef46c3a45c2))
* **design:** track open questions and retry assumptions with evidence ([#1176](https://github.com/sruja-ai/sruja/issues/1176)) ([8d57ec9](https://github.com/sruja-ai/sruja/commit/8d57ec92ab4259474d5793fd3941f233a5364e0d))
* **editor:** start and join a read-only live diagram session ([#1183](https://github.com/sruja-ai/sruja/issues/1183)) ([f9b6aaa](https://github.com/sruja-ai/sruja/commit/f9b6aaa4ded855362695737b4616a50e1b4ead03))
* **examples:** embed Sruja diagrams with guided playback and failure scenarios ([#1191](https://github.com/sruja-ai/sruja/issues/1191)) ([32e1657](https://github.com/sruja-ai/sruja/commit/32e1657026fe1b5f5b56866390c10c11866e34c6))
* **examples:** open Sruja's own architecture from a link ([#1162](https://github.com/sruja-ai/sruja/issues/1162)) ([8468731](https://github.com/sruja-ai/sruja/commit/846873142466475885f3ad9bd784297080fc9b9a))
* **playback:** compare timeout attempts on a selected connection ([#1160](https://github.com/sruja-ai/sruja/issues/1160)) ([60675e6](https://github.com/sruja-ai/sruja/commit/60675e6f2664eefd7342febbf76e9f178f8aaa6d))
* **playback:** trace connected calls and compare retries under a deadline ([#1188](https://github.com/sruja-ai/sruja/issues/1188)) ([d4d43e2](https://github.com/sruja-ai/sruja/commit/d4d43e2d42a92fd21160cde7bd10a265d62bd59e))
* **present:** play and pause the talk ([#1161](https://github.com/sruja-ai/sruja/issues/1161)) ([c297f29](https://github.com/sruja-ai/sruja/commit/c297f29a37d598f2b3d197fb322768b849f7b425))
* **rules:** calculate timeout scenarios for one synchronous dependency ([#1159](https://github.com/sruja-ai/sruja/issues/1159)) ([0445a1e](https://github.com/sruja-ai/sruja/commit/0445a1e2069eef77acfad11eae836ffcd7fbff8d))
* **server:** back up team links daily and protect the database from deletion ([#1146](https://github.com/sruja-ai/sruja/issues/1146)) ([cd93630](https://github.com/sruja-ai/sruja/commit/cd93630ef7e97a8f03a545454faaac423a8c33c4))
* **server:** send sign-in notices through Google Workspace SMTP ([#1181](https://github.com/sruja-ai/sruja/issues/1181)) ([d5578aa](https://github.com/sruja-ai/sruja/commit/d5578aa8a7ae5463ea806276a6f6c6e25ffa53d0))
* **server:** stream live team diagrams to authorized readers ([#1167](https://github.com/sruja-ai/sruja/issues/1167)) ([ab068bc](https://github.com/sruja-ai/sruja/commit/ab068bce3178f7d5d473ffd2069dd3fd59fbe4a9))
* **site:** let visitors try a checkout review and explore Sruja’s architecture ([#1182](https://github.com/sruja-ai/sruja/issues/1182)) ([974a86c](https://github.com/sruja-ai/sruja/commit/974a86ca1409b1e055a66c26dbc969347ef702bd))
* **site:** show how Sruja shares a diagram in four steps ([#1174](https://github.com/sruja-ai/sruja/issues/1174)) ([ccc7ed4](https://github.com/sruja-ai/sruja/commit/ccc7ed4a3164153e4f75a13868fdc0d63d73fbf2))


### Bug Fixes

* **agents:** include inherited decisions in component and flow context ([#1177](https://github.com/sruja-ai/sruja/issues/1177)) ([a1a3904](https://github.com/sruja-ai/sruja/commit/a1a3904f6f8933732bd1e603d8e7fe20c1467e73))
* **analytics:** switch site and editor to the new Umami website ([#1189](https://github.com/sruja-ai/sruja/issues/1189)) ([f061ca1](https://github.com/sruja-ai/sruja/commit/f061ca125e9ede31a2e28a5a8578f2b22516182b))
* **canvas:** hide the partial diagram notice when all blocks fit ([#1173](https://github.com/sruja-ai/sruja/issues/1173)) ([ea7c9cc](https://github.com/sruja-ai/sruja/commit/ea7c9ccd20f11ee889da6d83870ef09df8fb975a))
* **canvas:** keep additions inside nested designs and make navigation visible ([#1178](https://github.com/sruja-ai/sruja/issues/1178)) ([cd217a3](https://github.com/sruja-ai/sruja/commit/cd217a32996c6bf9f27a59ad2ec6bfb94736335a))
* **canvas:** preserve Library undo outside live session dialogs ([#1185](https://github.com/sruja-ai/sruja/issues/1185)) ([ae8ca05](https://github.com/sruja-ai/sruja/commit/ae8ca05298488a217c83f0ddb2d1c5c791d7431c))
* **cli:** check and question every diagram in a file ([#1145](https://github.com/sruja-ai/sruja/issues/1145)) ([fae10f4](https://github.com/sruja-ai/sruja/commit/fae10f400a2618f0d858e4c4abb60a45eb2a1e23))
* **editor:** fill the window and recover blank live viewports ([#1187](https://github.com/sruja-ai/sruja/issues/1187)) ([e84e9f2](https://github.com/sruja-ai/sruja/commit/e84e9f2047bc942d357b5acf22c4ca5b60e45757))
* **present:** centre the Play icon in its button on phones ([#1166](https://github.com/sruja-ai/sruja/issues/1166)) ([2a6d38c](https://github.com/sruja-ai/sruja/commit/2a6d38cf1cfafce18e9a4f35d5e944ad68f876c9))
* **present:** keep the talk's buttons on one row on phones ([#1165](https://github.com/sruja-ai/sruja/issues/1165)) ([a79b1a4](https://github.com/sruja-ai/sruja/commit/a79b1a477d551eede266bb4a6f4dffde68c1dcdc))
* **reviews:** reverify Teams recipients before delivery ([#1164](https://github.com/sruja-ai/sruja/issues/1164)) ([d5496d5](https://github.com/sruja-ai/sruja/commit/d5496d5f9193d91d18cdb1983142c984f4e30c85))
* **server:** keep zero-width spaces and count default-ignorable characters as blank ([#1073](https://github.com/sruja-ai/sruja/issues/1073)) ([1495681](https://github.com/sruja-ai/sruja/commit/1495681d4f791353fd1f37cf142124c7c47b8aa2))

## [0.16.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.15.0...sruja-v0.16.0) (2026-12-27)


### Features

* **account:** add an account menu to the top bar ([#1096](https://github.com/sruja-ai/sruja/issues/1096)) ([65c3702](https://github.com/sruja-ai/sruja/commit/65c3702c45f78f8d2a670920a537add599216aae))
* **account:** show whether Google, GitHub or both open the account ([#1116](https://github.com/sruja-ai/sruja/issues/1116)) ([f0b3394](https://github.com/sruja-ai/sruja/commit/f0b3394223dc8def1ef1ced7111f4893757ebb9b))
* **agents:** accept a suggestion that holds one change in one press ([#1136](https://github.com/sruja-ai/sruja/issues/1136)) ([8b5bc87](https://github.com/sruja-ai/sruja/commit/8b5bc87c42b1578f2f1191d666586557f18638e7))
* **agents:** ask any AI chat for one change and preview its reply ([#1121](https://github.com/sruja-ai/sruja/issues/1121)) ([23e5768](https://github.com/sruja-ai/sruja/commit/23e5768235ab64fe81ab0194260fa15862f3ba70))
* **agents:** let a coding agent open the editor when the person asks ([#1137](https://github.com/sruja-ai/sruja/issues/1137)) ([d3344aa](https://github.com/sruja-ai/sruja/commit/d3344aa1187893292b56c7244cf1dfb785f4d579))
* **agents:** review a linked agent's suggestion in the editor ([#1122](https://github.com/sruja-ai/sruja/issues/1122)) ([9f31116](https://github.com/sruja-ai/sruja/commit/9f31116a937400fcaa24934f166c9e68a336fc55))
* **analytics:** count visits and feature use with cookieless Umami ([#1089](https://github.com/sruja-ai/sruja/issues/1089)) ([7fd9a49](https://github.com/sruja-ai/sruja/commit/7fd9a49730ef938bacaa0bc8b750711c90e887ce))
* **auth:** add Sign in with GitHub where the service allows it ([#1095](https://github.com/sruja-ai/sruja/issues/1095)) ([86ed12a](https://github.com/sruja-ai/sruja/commit/86ed12ae21c6e84cd26c1626f4d6d4d234aa6fd0))
* **auth:** connect GitHub to the Google account with the same address ([#1102](https://github.com/sruja-ai/sruja/issues/1102)) ([f04a810](https://github.com/sruja-ai/sruja/commit/f04a8105d9304db6582524bd84332036d8e235bd))
* **auth:** email the account owner when a sign-in is added ([#1140](https://github.com/sruja-ai/sruja/issues/1140)) ([37363c6](https://github.com/sruja-ai/sruja/commit/37363c6d3a74aa91f06f9a54846b7b2dcb8942c0))
* **auth:** join GitHub to the Google account with the same verified address ([#1113](https://github.com/sruja-ai/sruja/issues/1113)) ([a76e556](https://github.com/sruja-ai/sruja/commit/a76e556293f022dd7e133aec65a776aa43ed0a6a))
* **review:** link to a finding on an exact published team version ([#1120](https://github.com/sruja-ai/sruja/issues/1120)) ([773316d](https://github.com/sruja-ai/sruja/commit/773316d370ccb2e4a5b7cab7954e65a5b86e2c83)), refs [#1103](https://github.com/sruja-ai/sruja/issues/1103)
* **reviews:** add private Microsoft Teams review notifications behind flags ([#1106](https://github.com/sruja-ai/sruja/issues/1106)) ([12c38de](https://github.com/sruja-ai/sruja/commit/12c38de3a57c0cea2decf1f275949e3d5b1a5f5b)), refs [#1079](https://github.com/sruja-ai/sruja/issues/1079)
* **reviews:** send private Slack notifications to assigned reviewers ([#1098](https://github.com/sruja-ai/sruja/issues/1098)) ([7340ffc](https://github.com/sruja-ai/sruja/commit/7340ffc0ce8060601f1418ef28cad5a04ad05756))
* **reviews:** share an exact version in Teams or copy a message for chat ([#1097](https://github.com/sruja-ai/sruja/issues/1097)) ([68c5c61](https://github.com/sruja-ai/sruja/commit/68c5c612c388b99f1033865b8dcef486c02985a4))
* **server:** accept GitHub sign-in for links to named people ([#1087](https://github.com/sruja-ai/sruja/issues/1087)) ([65361b9](https://github.com/sruja-ai/sruja/commit/65361b93b930d65e53feb8cd2bbd30939f87ed63))
* **share:** explain channel setup and what Sruja sends in Link settings ([#1080](https://github.com/sruja-ai/sruja/issues/1080)) ([11a1826](https://github.com/sruja-ai/sruja/commit/11a1826397e662b1a9d5332e6e33a46d2d236055))


### Bug Fixes

* **auth:** show sign-in progress and explain a sign-in that did not finish ([#1090](https://github.com/sruja-ai/sruja/issues/1090)) ([5f452f1](https://github.com/sruja-ai/sruja/commit/5f452f198853b0409d0b6aaa2ceab2e2b7f62a67))
* **canvas:** keep zoomed-out labels readable and inside their boxes ([#1117](https://github.com/sruja-ai/sruja/issues/1117)) ([0bea633](https://github.com/sruja-ai/sruja/commit/0bea633356d852ac34ad640148d4084e7cefcbfc))
* **hosting:** enforce the app policy without breaking saved diagrams ([#1092](https://github.com/sruja-ai/sruja/issues/1092)) ([15d91a2](https://github.com/sruja-ai/sruja/commit/15d91a254b8c9be85c9c7c40d42b3759df0192ce))
* **hosting:** enforce the security policy of the app ([#1085](https://github.com/sruja-ai/sruja/issues/1085)) ([7141933](https://github.com/sruja-ai/sruja/commit/71419339fb1589d40c06f4a396cc2dfa6210e8a2))
* **hosting:** keep the files of recent builds for pages that are already open ([#1081](https://github.com/sruja-ai/sruja/issues/1081)) ([3dd382f](https://github.com/sruja-ai/sruja/commit/3dd382fb13d2f97754901e38a056018b3c18737f))
* **io:** bound policy import file reading before parsing ([#1065](https://github.com/sruja-ai/sruja/issues/1065)) ([d504a00](https://github.com/sruja-ai/sruja/commit/d504a0056fd7f2b26fb6e4f25034b1abbcc020eb))
* **panels:** drop stale stop and copy results after account switch or refusal ([#1138](https://github.com/sruja-ai/sruja/issues/1138)) ([ac71699](https://github.com/sruja-ai/sruja/commit/ac716999ca4b5ecaecefd81d5f73d9748ae5b7f2))
* **panels:** keep the workspace still when a question opens its setting ([#1119](https://github.com/sruja-ai/sruja/issues/1119)) ([f6bb1c4](https://github.com/sruja-ai/sruja/commit/f6bb1c4f29dabbeb3424c1458c82c3ec0919083e))
* **review:** keep answer drafts and say when an answered rule still blocks ([#1107](https://github.com/sruja-ai/sruja/issues/1107)) ([ab8e946](https://github.com/sruja-ai/sruja/commit/ab8e946fb99dddd5e524e3bd5b5c83e96f09ac16))
* **review:** start an imported diagram with design questions ([#1114](https://github.com/sruja-ai/sruja/issues/1114)) ([e202f72](https://github.com/sruja-ai/sruja/commit/e202f720da4073df4f172496b82ff48d2c579728))
* **share:** say why team links are off and why "Make a link" is disabled ([#1088](https://github.com/sruja-ai/sruja/issues/1088)) ([824a9b1](https://github.com/sruja-ai/sruja/commit/824a9b117f96b56c222e37a6a291a1e25a2a02ce))
* **ui:** harden Slack/handoff flows and polish account and review card UX ([#1105](https://github.com/sruja-ai/sruja/issues/1105)) ([f0d4a53](https://github.com/sruja-ai/sruja/commit/f0d4a53567d835b754a242d7c7bd513e68b82b2e))


### Reverts

* **hosting:** put the app policy back to report-only ([#1091](https://github.com/sruja-ai/sruja/issues/1091)) ([1f94238](https://github.com/sruja-ai/sruja/commit/1f94238b35521103b665e88f98d2922f7c09ed5a))

## [0.15.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.14.0...sruja-v0.15.0) (2026-12-27)


### Features

* **agents:** add a Sruja plugin for Claude Code and Codex ([#943](https://github.com/sruja-ai/sruja/issues/943)) ([38a17a0](https://github.com/sruja-ai/sruja/commit/38a17a068e2a7b9727e9b84f127a771fade3f589))
* **app:** report hosted app crashes to Sentry without private data ([#1053](https://github.com/sruja-ai/sruja/issues/1053)) ([7e34ff4](https://github.com/sruja-ai/sruja/commit/7e34ff41cd7d969a9c4a80e795f0e2895493cb4c))
* **canvas:** simplify zoomed-out views and focus one block ([#955](https://github.com/sruja-ai/sruja/issues/955)) ([8edeabc](https://github.com/sruja-ai/sruja/commit/8edeabcfbb075a67aa8980776bf288c7d720271d))
* **cli:** flag potentially outdated architecture facts on code-only changes ([#1011](https://github.com/sruja-ai/sruja/issues/1011)) ([10d64fa](https://github.com/sruja-ai/sruja/commit/10d64fa77bfb919933451a8d46e073da6a62edd6))
* **cli:** gate policy changes and retry growth in design reviews ([#945](https://github.com/sruja-ai/sruja/issues/945)) ([eaa64e2](https://github.com/sruja-ai/sruja/commit/eaa64e2221297d8a376f2fbac687ffb1d54f1dd8))
* **cli:** link the MCP server to a locally served editor with --link ([#968](https://github.com/sruja-ai/sruja/issues/968)) ([e1cd9f0](https://github.com/sruja-ai/sruja/commit/e1cd9f0742f817ada26e6d8ad87e0a18d0a1e80d))
* **dev:** ask another Orca agent for advice from the current workspace ([#1006](https://github.com/sruja-ai/sruja/issues/1006)) ([7ac16ba](https://github.com/sruja-ai/sruja/commit/7ac16ba6767d8e93d1116fed0057551d46e0af0c))
* **discussion:** reopen the scenario step a reader tested ([#964](https://github.com/sruja-ai/sruja/issues/964)) ([ed2910b](https://github.com/sruja-ai/sruja/commit/ed2910be1cb63e67eed985401128db70085d66c1))
* **i18n:** Spanish pilot for the first-use journey ([#1027](https://github.com/sruja-ai/sruja/issues/1027)) ([15ffa1e](https://github.com/sruja-ai/sruja/commit/15ffa1eebdad0314ed645160aa2e68d0cdf5eb42))
* **portfolio:** review follow-ups, controls, history and capacity across systems ([#958](https://github.com/sruja-ai/sruja/issues/958)) ([620f944](https://github.com/sruja-ai/sruja/commit/620f9440fc48395d1f9173a8529a795cc2af6682))
* **review:** show three priorities across rule packs ([#954](https://github.com/sruja-ai/sruja/issues/954)) ([617066b](https://github.com/sruja-ai/sruja/commit/617066b85e740c1c9a6d3aa32bb6b70ebcccecb8))
* **server:** track discussion follow-ups and support 100 readers per link ([#944](https://github.com/sruja-ai/sruja/issues/944)) ([dae92ac](https://github.com/sruja-ai/sruja/commit/dae92ac5811e6326ebd31274db45036cb67192c9))
* **share:** let any Google account make team links ([#965](https://github.com/sruja-ai/sruja/issues/965)) ([d0ed464](https://github.com/sruja-ai/sruja/commit/d0ed464cddf86ec553330cfdc0bc7982153b6384))
* **site:** give sruja.ai a home page and move the app to app.sruja.ai ([#1055](https://github.com/sruja-ai/sruja/issues/1055)) ([257b1eb](https://github.com/sruja-ai/sruja/commit/257b1eb16ea912079adbabc72aeb222dd82e4ab8))
* **site:** send sruja.ai/slack to the Slack invite ([#1056](https://github.com/sruja-ai/sruja/issues/1056)) ([faa60a4](https://github.com/sruja-ai/sruja/commit/faa60a41346cdf0b00d9761f0c8f4d5bc3d1d577))
* **workspace:** connect system maintenance, diagram review and capacity planning ([#946](https://github.com/sruja-ai/sruja/issues/946)) ([62f8ef2](https://github.com/sruja-ai/sruja/commit/62f8ef22cdeaa01b20f17d4c081fa72d79004853))


### Bug Fixes

* **dev:** give each Orca worker a separate worktree ([#1008](https://github.com/sruja-ai/sruja/issues/1008)) ([b8be20f](https://github.com/sruja-ai/sruja/commit/b8be20ffdf410abc332eee5da97c1f672940bcb7))
* **export:** use only a well-formed palette colour in the SVG export ([#1015](https://github.com/sruja-ai/sruja/issues/1015)) ([7ccfe4c](https://github.com/sruja-ai/sruja/commit/7ccfe4ccade9a6c55c04eaccf9032731f0cf14b6))
* **header:** keep the open diagram's name readable inside a system ([#967](https://github.com/sruja-ai/sruja/issues/967)) ([c4ecb2b](https://github.com/sruja-ai/sruja/commit/c4ecb2b40ef44fda78e77e77d547e118cda69100))
* **io:** bound the depth of a pasted clipboard and guard the paste ([#1042](https://github.com/sruja-ai/sruja/issues/1042)) ([89e6f74](https://github.com/sruja-ai/sruja/commit/89e6f745fd1d04f77e2ccd89b1f96e3ae823814b))
* **io:** protect oversized saves and offer a complete recovery download ([#1051](https://github.com/sruja-ai/sruja/issues/1051)) ([60238bb](https://github.com/sruja-ai/sruja/commit/60238bb18a97be41554c934db2810284c0b61c57))
* **io:** refuse a diagram file over 5 MiB before reading it ([#1040](https://github.com/sruja-ai/sruja/issues/1040)) ([40245d6](https://github.com/sruja-ai/sruja/commit/40245d635e2720cbeaab132774d4572a0fc948b8))
* **panels:** stop opening a panel from taking focus out of a field ([#957](https://github.com/sruja-ai/sruja/issues/957)) ([31878b9](https://github.com/sruja-ai/sruja/commit/31878b9728daef94fae8d438a8c7ceb12bdf893e))
* **phone:** make Review dismissible and expose navigation and sharing ([#1010](https://github.com/sruja-ai/sruja/issues/1010)) ([4c5beb6](https://github.com/sruja-ai/sruja/commit/4c5beb650d84b45155e42dbf60720c4521874ecc))
* **portfolio:** clarify maintenance totals and group follow-up filters ([#1009](https://github.com/sruja-ai/sruja/issues/1009)) ([bcac223](https://github.com/sruja-ai/sruja/commit/bcac223e781e8de637fbb1215e476a5547f6962e))
* **review:** explain check results and preserve focus in the policy editor ([#956](https://github.com/sruja-ai/sruja/issues/956)) ([4091349](https://github.com/sruja-ai/sruja/commit/40913490a93665c8ec844a5d0330f87b1c4f47b1))
* **server:** apply the Google-only provider check on the /me routes ([#1044](https://github.com/sruja-ai/sruja/issues/1044)) ([8fb48e9](https://github.com/sruja-ai/sruja/commit/8fb48e9e1983e8b469e49094ca0873cf9746c063))
* **server:** rate-limit the feedback and review reads per account ([#1039](https://github.com/sruja-ai/sruja/issues/1039)) ([79bb324](https://github.com/sruja-ai/sruja/commit/79bb32415daadf158a6ef24702ab3e093773defd))
* **server:** refuse control and format characters in discussion and review text ([#1061](https://github.com/sruja-ai/sruja/issues/1061)) ([dd19f9a](https://github.com/sruja-ai/sruja/commit/dd19f9af34c47606af8c954f521e4baeb9cb14a0))
* **undo:** keep inner diagrams when the undone step did not add their block ([#951](https://github.com/sruja-ai/sruja/issues/951)) ([0353102](https://github.com/sruja-ai/sruja/commit/03531029ea6b1d58e053883f7981c35e791a4e05))
* **undo:** replay redo in order and guard block removals ([#953](https://github.com/sruja-ai/sruja/issues/953)) ([7afa725](https://github.com/sruja-ai/sruja/commit/7afa7251b4b8ff416528ce035f54165996529b98))

## [0.14.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.13.0...sruja-v0.14.0) (2026-12-26)


### Features

* **brand:** add product-in-action social preview card ([#921](https://github.com/sruja-ai/sruja/issues/921)) ([1933ba3](https://github.com/sruja-ai/sruja/commit/1933ba34391d7010bd41d41d5e6fe9f8da23426c))
* **canvas:** offer Describe your system on the first screen ([#912](https://github.com/sruja-ai/sruja/issues/912)) ([f02af39](https://github.com/sruja-ai/sruja/commit/f02af3916c77866432daf2ab084377fc6d018231))
* **cli:** package the optional review skill and verify its installed probe ([#832](https://github.com/sruja-ai/sruja/issues/832)) ([6f16535](https://github.com/sruja-ai/sruja/commit/6f16535137c24ec5e1a72ca109dc3639d184c0a8))
* **compare:** list values a deployed file gives differently and take them one at a time ([#905](https://github.com/sruja-ai/sruja/issues/905)) ([51e4cc1](https://github.com/sruja-ai/sruja/commit/51e4cc1525b6de0362d1ec847b2d9346b6146259))
* **flows:** show an audience only what a story needs, and end it clearly ([#924](https://github.com/sruja-ai/sruja/issues/924)) ([41543db](https://github.com/sruja-ai/sruja/commit/41543dbe7c817001da3da0865d45c2f65376736a))
* **impact:** answer what depends on a block in plain sentences ([#923](https://github.com/sruja-ai/sruja/issues/923)) ([788c8e9](https://github.com/sruja-ai/sruja/commit/788c8e9b750f88fa8c0f5446e64615929af09d8f))
* **import:** draw connections from service addresses in environment settings ([#918](https://github.com/sruja-ai/sruja/issues/918)) ([93c4ad0](https://github.com/sruja-ai/sruja/commit/93c4ad027236abee4715b2f6bceae5317f41c3ab))
* **review:** name the two review views in plain words ([#913](https://github.com/sruja-ai/sruja/issues/913)) ([447e13f](https://github.com/sruja-ai/sruja/commit/447e13f8a1a5d6758925998d649013be91e71898))


### Bug Fixes

* **compare:** only add blocks and connections in bulk when comparing with deployed files ([#897](https://github.com/sruja-ai/sruja/issues/897)) ([b1b28c1](https://github.com/sruja-ai/sruja/commit/b1b28c1d89689fe04043528306be7ef24b6ef767))
* **compare:** report a question newly raised about another block ([#908](https://github.com/sruja-ai/sruja/issues/908)) ([627ac41](https://github.com/sruja-ai/sruja/commit/627ac413983f16fa12d0be110dbf79f5a6c9b723)), closes [#906](https://github.com/sruja-ai/sruja/issues/906)
* **editor:** make important controls easier to reach on desktop and phones ([#894](https://github.com/sruja-ai/sruja/issues/894)) ([af5c954](https://github.com/sruja-ai/sruja/commit/af5c954dc7f00ff432f70bea40b138fcc34cba6d))
* **examples:** distinguish AWS and Azure order diagrams ([#848](https://github.com/sruja-ai/sruja/issues/848)) ([#907](https://github.com/sruja-ai/sruja/issues/907)) ([565cfa6](https://github.com/sruja-ai/sruja/commit/565cfa646a8375ac4d7c20fe7e6f85c2e1f0ee5e))
* **flows:** keep the caller when a recorded scenario visits several services ([#919](https://github.com/sruja-ai/sruja/issues/919)) ([89bfb1d](https://github.com/sruja-ai/sruja/commit/89bfb1d8cbb9db619b424f0c9a97f71af98bac43))
* **impact:** end a linked connection's sentence on the block at its far side ([#925](https://github.com/sruja-ai/sruja/issues/925)) ([175f5ba](https://github.com/sruja-ai/sruja/commit/175f5ba29de7bd92836c9552f0fcb4a5199003ed))
* **import:** leave the meaning of an imported dependency unspecified ([#903](https://github.com/sruja-ai/sruja/issues/903)) ([ce56b29](https://github.com/sruja-ai/sruja/commit/ce56b29f3e0c0955ee2daefce06233440a22bb0b))
* **import:** show settings a file or outline never gave as unknown ([#899](https://github.com/sruja-ai/sruja/issues/899)) ([dbb8791](https://github.com/sruja-ai/sruja/commit/dbb87912482478eccc189cd3645c8665dced1a72))
* **properties:** keep fields still while pressing their labels ([#846](https://github.com/sruja-ai/sruja/issues/846)) ([#896](https://github.com/sruja-ai/sruja/issues/896)) ([9c2ba36](https://github.com/sruja-ai/sruja/commit/9c2ba36662ea9fe851c9371e1fde6af3a67eda39))
* **review:** simplify empty diagrams and advisory-only reviews ([#895](https://github.com/sruja-ai/sruja/issues/895)) ([2e33e21](https://github.com/sruja-ai/sruja/commit/2e33e21387293347616c26c88dfe2fcee6528c11))
* **share:** show link settings above the Library ([#915](https://github.com/sruja-ai/sruja/issues/915)) ([05ff95d](https://github.com/sruja-ai/sruja/commit/05ff95dd9f0a7288a2249829a35a348a731f0b1b))
* stabilize diagram reimports, phone backups and editor navigation ([#893](https://github.com/sruja-ai/sruja/issues/893)) ([064715e](https://github.com/sruja-ai/sruja/commit/064715e29d46738c95a72bbbded392d902bc8379))
* **ui:** scope browser review consent and keep diagram context current ([#900](https://github.com/sruja-ai/sruja/issues/900)) ([2916b58](https://github.com/sruja-ai/sruja/commit/2916b5857988e29b93e822ec7303fd1442ec59cc))


### Performance Improvements

* **build:** keep lazy helpers and sharing out of startup ([#909](https://github.com/sruja-ai/sruja/issues/909)) ([022665f](https://github.com/sruja-ai/sruja/commit/022665f044decd7329a4a033c4bd3411935ddfa2))

## [0.13.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.12.0...sruja-v0.13.0) (2026-12-26)


### Features

* **cli:** show in diff when worst-case retry calls increase ([#885](https://github.com/sruja-ai/sruja/issues/885)) ([eb4dd3f](https://github.com/sruja-ai/sruja/commit/eb4dd3ff054ca7094cb04c2905826702a39d71da)), closes [#872](https://github.com/sruja-ai/sruja/issues/872)
* **cli:** warn when requested and evaluated pack versions differ ([#879](https://github.com/sruja-ai/sruja/issues/879)) ([0cf0c13](https://github.com/sruja-ai/sruja/commit/0cf0c1370e9dee24c4780d3d72ccea01dd1c02b4))
* **import:** open existing systems directly from the empty canvas ([#878](https://github.com/sruja-ai/sruja/issues/878)) ([ab66a35](https://github.com/sruja-ai/sruja/commit/ab66a35445dad784714cca13e5374d5459e5480b))
* **import:** validate AI-generated diagrams and explain corrections ([#881](https://github.com/sruja-ai/sruja/issues/881)) ([e8baffb](https://github.com/sruja-ai/sruja/commit/e8baffb163e60677bbbe19cd4213ea4fa65654c0))
* **review:** jump from the CI blocker count to the first blocking finding ([#870](https://github.com/sruja-ai/sruja/issues/870)) ([#880](https://github.com/sruja-ai/sruja/issues/880)) ([44ec441](https://github.com/sruja-ai/sruja/commit/44ec441cb8cdb08e351ad44504d8f07c9db9f77b))
* **review:** open company policies from pack settings ([#884](https://github.com/sruja-ai/sruja/issues/884)) ([b5ee2a3](https://github.com/sruja-ai/sruja/commit/b5ee2a39f69ac800d15eedbb731891aab0f97362))


### Bug Fixes

* **build:** load the layers editor when its section opens ([#892](https://github.com/sruja-ai/sruja/issues/892)) ([913949d](https://github.com/sruja-ai/sruja/commit/913949d6bfbe8e733ff7971bd4cb984cd81611eb))
* **concerns:** use the local date and show team concerns below the key journeys ([#858](https://github.com/sruja-ai/sruja/issues/858)) ([e62694b](https://github.com/sruja-ai/sruja/commit/e62694baaf9d6acdf0288f60341d123d9d365e08))
* **import:** keep import choices together on narrow screens ([#882](https://github.com/sruja-ai/sruja/issues/882)) ([a1517b6](https://github.com/sruja-ai/sruja/commit/a1517b6380f3222475cd423ff4c87df50b3e7725))
* **phone:** keep the chosen tab when properties open after a tap ([#861](https://github.com/sruja-ai/sruja/issues/861)) ([c041fbf](https://github.com/sruja-ai/sruja/commit/c041fbffa857c549dcf8806dae2b4ee66a1f3f20))
* **phone:** open a block's properties when it is tapped in a narrow window ([#857](https://github.com/sruja-ai/sruja/issues/857)) ([462ab4f](https://github.com/sruja-ai/sruja/commit/462ab4f40f0f091b702d07bf7b93e2e4b93e6c79))
* **project:** clear a refused target file and show names in the link editor ([#859](https://github.com/sruja-ai/sruja/issues/859)) ([0763d67](https://github.com/sruja-ai/sruja/commit/0763d679c2f03aec91d4f9da9c91539f8becdb76))
* **review:** keep lost retry evidence unverified across reimports ([#877](https://github.com/sruja-ai/sruja/issues/877)) ([b81eadd](https://github.com/sruja-ai/sruja/commit/b81eaddbf1730fcc1d373a1b10bf8b65127997c1))
* **rules:** treat whitespace-only policy evidence as missing ([#865](https://github.com/sruja-ai/sruja/issues/865)) ([#883](https://github.com/sruja-ai/sruja/issues/883)) ([d6e5d37](https://github.com/sruja-ai/sruja/commit/d6e5d375c65611236a30f72153e8db6a570362db))
* **share:** refresh the list of links for a copy and name places without IDs ([#860](https://github.com/sruja-ai/sruja/issues/860)) ([83e97ba](https://github.com/sruja-ai/sruja/commit/83e97ba4a87ca8e3bf95640f581a58b0f2674a9e))
* **storage:** prevent duplicate migration backups and restore navigation checks ([#886](https://github.com/sruja-ai/sruja/issues/886)) ([e8f4db7](https://github.com/sruja-ai/sruja/commit/e8f4db7114321aef0043cac15fbd7e2699a3447c))

## [0.12.0](https://github.com/sruja-ai/sruja/compare/sruja-v0.11.1...sruja-v0.12.0) (2026-12-25)


### Features

* **blocks:** explain how shape and kind affect a review ([#816](https://github.com/sruja-ai/sruja/issues/816)) ([94a1662](https://github.com/sruja-ai/sruja/commit/94a1662573d887fbd4498c88063acf373e66f130))
* **blocks:** let a single block use a different shape without changing its type ([#845](https://github.com/sruja-ai/sruja/issues/845)) ([948ad52](https://github.com/sruja-ai/sruja/commit/948ad52d2911f3ff4967aeaecf2ae30c646fc8bd))
* **cli:** check linked projects in both Git trees during architecture review ([#837](https://github.com/sruja-ai/sruja/issues/837)) ([b3b838d](https://github.com/sruja-ai/sruja/commit/b3b838d9b892b739735ac1226da2ce537248a2f7))
* **cli:** compare a working diagram with a local Git revision ([#815](https://github.com/sruja-ai/sruja/issues/815)) ([45c0157](https://github.com/sruja-ai/sruja/commit/45c01570a78dd20a07ff93525803e21073728af1)), closes [#247](https://github.com/sruja-ai/sruja/issues/247)
* **cli:** compare multi-diagram files by name in sruja diff ([#793](https://github.com/sruja-ai/sruja/issues/793)) ([92331c1](https://github.com/sruja-ai/sruja/commit/92331c1407b46c7f9fe19e0aa81857efea355324))
* **cli:** run the architecture comparison in one command ([#795](https://github.com/sruja-ai/sruja/issues/795)) ([5c95848](https://github.com/sruja-ai/sruja/commit/5c95848c8022dfee7b34950536d013ec122b51b0))
* **cli:** validate diagram links across local project files ([#799](https://github.com/sruja-ai/sruja/issues/799)) ([00047f4](https://github.com/sruja-ai/sruja/commit/00047f4319f1b0f1de9411a3b843eaa563f2d0af))
* **context:** trace labeled links on diagrams, flows and connections ([#825](https://github.com/sruja-ai/sruja/issues/825)) ([16c01be](https://github.com/sruja-ai/sruja/commit/16c01be39b8460af79016c86e25d3c8502cd7df4))
* **directory:** link a block to another team's published system ([#794](https://github.com/sruja-ai/sruja/issues/794)) ([8f8af6a](https://github.com/sruja-ai/sruja/commit/8f8af6a92662e9b6db10c1394101997fb9a63aa1))
* **directory:** link directly to a service inside a published system ([#833](https://github.com/sruja-ai/sruja/issues/833)) ([256db7b](https://github.com/sruja-ai/sruja/commit/256db7befd344c5c27bfdf2fd8cfbafe49443e4f))
* **download:** choose outside links per attachment for one JSON copy ([#830](https://github.com/sruja-ai/sruja/issues/830)) ([1f550d9](https://github.com/sruja-ai/sruja/commit/1f550d9b0b602226f34865b91f1c83c2690cc766))
* **editor:** offer opt-in, read-only WebMCP review and patch previews ([#835](https://github.com/sruja-ai/sruja/issues/835)) ([de62fe3](https://github.com/sruja-ai/sruja/commit/de62fe372d0ec18c7b85c98c7c8f53e150af47f7))
* **help:** find team review, project navigation and recovery guides ([#824](https://github.com/sruja-ai/sruja/issues/824)) ([dbfa4bf](https://github.com/sruja-ai/sruja/commit/dbfa4bf01d717e1a89078545dd01378cb5eaa4eb))
* **library:** browse linked diagrams from a local project folder ([#802](https://github.com/sruja-ai/sruja/issues/802)) ([7ea3fd2](https://github.com/sruja-ai/sruja/commit/7ea3fd2adf62f9634716f438883e4fbdc30a74f5))
* **library:** show which directory systems and team links need attention ([#780](https://github.com/sruja-ai/sruja/issues/780)) ([295aba9](https://github.com/sruja-ai/sruja/commit/295aba9e4619b918a1fc04ad3e3289ead276590f))
* **overview:** show declared dependency versions and open team review ([#831](https://github.com/sruja-ai/sruja/issues/831)) ([4d2103c](https://github.com/sruja-ai/sruja/commit/4d2103caa36f62ccef49c5f65ad3c54d30dfa5da))
* **overview:** show which systems depend on a published one ([#235](https://github.com/sruja-ai/sruja/issues/235), switched off) ([#801](https://github.com/sruja-ai/sruja/issues/801)) ([f41a776](https://github.com/sruja-ai/sruja/commit/f41a776fdbcff3702b6279acc374dc32ab2cd76d))
* **overview:** trace team concerns to evidence and affected flows ([#829](https://github.com/sruja-ai/sruja/issues/829)) ([15f9219](https://github.com/sruja-ai/sruja/commit/15f92197554453d6065d9c737c395055484e5762))
* **policies:** add evidence and record decisions in the review and the policy sheet ([#750](https://github.com/sruja-ai/sruja/issues/750)) ([f79f0a6](https://github.com/sruja-ai/sruja/commit/f79f0a61899cc328a4a7787c34e99e9d6213dfb6))
* **policies:** keep evidence and decisions of policy checks, and show them in the CLI and MCP ([#749](https://github.com/sruja-ai/sruja/issues/749)) ([9f98792](https://github.com/sruja-ai/sruja/commit/9f987928edfd0c4398e60bca475251088487c56a))
* **project:** choose a diagram and repair moved files from the local viewer ([#842](https://github.com/sruja-ai/sruja/issues/842)) ([490c6c6](https://github.com/sruja-ai/sruja/commit/490c6c679c8b7a8857a93a7ebc9bfa300f21a154))
* **project:** preview and download a linked system for offline review ([#839](https://github.com/sruja-ai/sruja/issues/839)) ([58fc9cf](https://github.com/sruja-ai/sruja/commit/58fc9cfd52c0fc4c2c8c5d5ca0082e0d8f2ddaab))
* **review:** discuss the exact version from its review card ([#814](https://github.com/sruja-ai/sruja/issues/814)) ([b9810a8](https://github.com/sruja-ai/sruja/commit/b9810a84120fca8190229ecbdb14816b826fdbad))
* **review:** name who is responsible for each part of a system ([#736](https://github.com/sruja-ai/sruja/issues/736)) ([1081fbc](https://github.com/sruja-ai/sruja/commit/1081fbcf4005fd1ec2f329267f60dd106bc90748))
* **review:** resume local proposed changes from a verified diagram revision ([#843](https://github.com/sruja-ai/sruja/issues/843)) ([032fc27](https://github.com/sruja-ai/sruja/commit/032fc27da00793c1be0063adcfd8d394fd793c73))
* **share:** ask for the review of an exact version of a team link, and record the decision ([#761](https://github.com/sruja-ai/sruja/issues/761)) ([8b25dbe](https://github.com/sruja-ai/sruja/commit/8b25dbea701c1bc9c1df2918a5f78cce452805c6))
* **share:** discuss a team link's version in the app ([#734](https://github.com/sruja-ai/sruja/issues/734)) ([5617fe8](https://github.com/sruja-ai/sruja/commit/5617fe8f3c1673cb23a51011f919a191edc89aa9))
* **share:** keep the discussions that wait for each person ([#732](https://github.com/sruja-ai/sruja/issues/732)) ([#769](https://github.com/sruja-ai/sruja/issues/769)) ([a5ec077](https://github.com/sruja-ai/sruja/commit/a5ec077af8cdb6da2307bd74149deafadbf2e8d1))
* **share:** let people write in team discussions ([#748](https://github.com/sruja-ai/sruja/issues/748)) ([6aabec1](https://github.com/sruja-ai/sruja/commit/6aabec1fa5f81b4c7aee47cbe35b0f3ed940c593))
* **share:** preview the outside addresses omitted from a copy ([#817](https://github.com/sruja-ai/sruja/issues/817)) ([e7b9370](https://github.com/sruja-ai/sruja/commit/e7b93704f42cb44e83bf8ec399329d675e5118bc))
* **share:** record which systems a listed link points at and list its dependants ([#796](https://github.com/sruja-ai/sruja/issues/796)) ([596733e](https://github.com/sruja-ai/sruja/commit/596733e9e95bc82d1fd896440e57446384e6812b)), closes [#235](https://github.com/sruja-ai/sruja/issues/235)
* **share:** record who replaced a reviewer, and tell every reader ([#777](https://github.com/sruja-ai/sruja/issues/777)) ([5effe3e](https://github.com/sruja-ai/sruja/commit/5effe3eff9de07b0c238abe8392aae0d7f8aa193))
* **share:** review a version of a team link in the app ([#779](https://github.com/sruja-ai/sruja/issues/779)) ([0f518f8](https://github.com/sruja-ai/sruja/commit/0f518f81ed40bc6eb9e90c77b500c8b16cb955a1))
* **share:** show the discussions that wait for a person ([#732](https://github.com/sruja-ai/sruja/issues/732)) ([#783](https://github.com/sruja-ai/sruja/issues/783)) ([2bd9af0](https://github.com/sruja-ai/sruja/commit/2bd9af03ae7d532e46cdcff8a58602a3110d1c59))
* **sharing:** support named personal Google accounts on opted-in services ([#841](https://github.com/sruja-ai/sruja/issues/841)) ([4596880](https://github.com/sruja-ai/sruja/commit/4596880eadd7676172cdb64ebb74bce4e6bed656))
* tell search engines and visitors without JavaScript what sruja.ai is ([#790](https://github.com/sruja-ai/sruja/issues/790)) ([21dd422](https://github.com/sruja-ai/sruja/commit/21dd42251fc179ce4af24f5035e94dd2d0b98e62))
* **ui:** ask for a star on GitHub in the status line ([#744](https://github.com/sruja-ai/sruja/issues/744)) ([0e5509c](https://github.com/sruja-ai/sruja/commit/0e5509c3f16b5e2013dc90a206bf39f9aec844e0))
* **workspace:** add an opt-in weekly Library summary for local systems ([#844](https://github.com/sruja-ai/sruja/issues/844)) ([620ce80](https://github.com/sruja-ai/sruja/commit/620ce806356eac200e25a94b3f6c703937e567e2))


### Bug Fixes

* **a11y:** fix the audit findings that block keyboard and screen reader users ([#788](https://github.com/sruja-ai/sruja/issues/788)) ([6d0b429](https://github.com/sruja-ai/sruja/commit/6d0b429c1450e60876a6a1281480c3f32008bd5c))
* **canvas:** resize once on rotation with reduced motion ([#812](https://github.com/sruja-ai/sruja/issues/812)) ([0d071f5](https://github.com/sruja-ai/sruja/commit/0d071f58c8a8eab585c5c25fc77af6964d7b07bb)), closes [#720](https://github.com/sruja-ai/sruja/issues/720)
* **ci:** compare archived files against the actual merge parent ([#822](https://github.com/sruja-ai/sruja/issues/822)) ([23f07b7](https://github.com/sruja-ai/sruja/commit/23f07b73b91afaec20203fd60d879486159d4365))
* **compare:** leave out the diagrams above and inside the open one ([#704](https://github.com/sruja-ai/sruja/issues/704)) ([#757](https://github.com/sruja-ai/sruja/issues/757)) ([9b2a8ec](https://github.com/sruja-ai/sruja/commit/9b2a8ec82f16694a2361c68529d7ce3e4bb39121))
* **describe:** keep sentence hints through edits and recover on keydown ([#811](https://github.com/sruja-ai/sruja/issues/811)) ([f46064a](https://github.com/sruja-ai/sruja/commit/f46064a8e78161fce42c5991db8f0f6b57f7220c)), closes [#721](https://github.com/sruja-ai/sruja/issues/721)
* **dialog:** give a box the focus back when a background dialog took it ([#807](https://github.com/sruja-ai/sruja/issues/807)) ([2676dc5](https://github.com/sruja-ai/sruja/commit/2676dc5d5669dcab6ac1397ea546413d01e75c82))
* **directory:** open the copy you already have instead of making another ([#804](https://github.com/sruja-ai/sruja/issues/804)) ([b247935](https://github.com/sruja-ai/sruja/commit/b24793546b83d711e6f844dba0be5342ac486005))
* **download:** warn about outside addresses and offer a copy without them ([#827](https://github.com/sruja-ai/sruja/issues/827)) ([b4b2293](https://github.com/sruja-ai/sruja/commit/b4b22936280de928d378cd9c94efca3d8dbfc4b6))
* **editor:** keep the sample and play controls visible on landscape phones ([#838](https://github.com/sruja-ai/sruja/issues/838)) ([09de1f2](https://github.com/sruja-ai/sruja/commit/09de1f22abb6fd87a30afa6f3528ee85d3ef7d79))
* **files:** keep what is being typed when a file opens ([#746](https://github.com/sruja-ai/sruja/issues/746)) ([a5eee18](https://github.com/sruja-ai/sruja/commit/a5eee18dae2e7f9bea01aa00b59df4f25a498c51))
* **help:** clarify Enter and F2 descriptions for a selected block ([#747](https://github.com/sruja-ai/sruja/issues/747)) ([a8c3a8f](https://github.com/sruja-ai/sruja/commit/a8c3a8f19ab4c4715da3eabd287712ac591fdcde))
* **library:** make and duplicate diagrams while one is only being viewed ([#759](https://github.com/sruja-ai/sruja/issues/759)) ([#760](https://github.com/sruja-ai/sruja/issues/760)) ([e7f7e1d](https://github.com/sruja-ai/sruja/commit/e7f7e1d88910f989060592b6d0901e69ea38c6c9))
* **library:** restore a diagram's opening name on Escape after a tab switch ([#805](https://github.com/sruja-ai/sruja/issues/805)) ([ff739bf](https://github.com/sruja-ai/sruja/commit/ff739bf9dd4f6bb1bf4f7fdfae0773c2567729ea))
* **library:** show a new name only when the browser stored it ([#762](https://github.com/sruja-ai/sruja/issues/762)) ([ebf9e2e](https://github.com/sruja-ai/sruja/commit/ebf9e2e8325dce271c4442f723389624ca21064c)), closes [#724](https://github.com/sruja-ai/sruja/issues/724)
* **mermaid:** show a line to copy in the message for a text with no box ([#753](https://github.com/sruja-ai/sruja/issues/753)) ([5c7823b](https://github.com/sruja-ai/sruja/commit/5c7823bafdde28819c57655eeb2b4cadc1cf5b5f))
* **model:** preserve grouped block order when reopening diagrams ([#818](https://github.com/sruja-ai/sruja/issues/818)) ([7f7356f](https://github.com/sruja-ai/sruja/commit/7f7356f6751cb68a268a0b8ffe02717437c19806))
* **packs:** offer to load the bundled packs again when their file fails ([#810](https://github.com/sruja-ai/sruja/issues/810)) ([81f2c71](https://github.com/sruja-ai/sruja/commit/81f2c714057a0523211207d8722626691389e53b))
* **policy:** name a missing detail as Properties does, and offer to switch on its pack ([#751](https://github.com/sruja-ai/sruja/issues/751)) ([49374e7](https://github.com/sruja-ai/sruja/commit/49374e79440d63e253f7bc7ff0b278b7d85eb6e7))
* **present:** show the scenario name whole in a phone's playback bar ([#800](https://github.com/sruja-ai/sruja/issues/800)) ([2be0071](https://github.com/sruja-ai/sruja/commit/2be00718a9776772295f60ed7853760c24bf7971))
* **project:** keep focus and latest view during browser navigation ([#809](https://github.com/sruja-ai/sruja/issues/809)) ([bf6c153](https://github.com/sruja-ai/sruja/commit/bf6c153bf844cb9c19303ac0e9aa18faddb7bdb5))
* **publish:** leave evidence that was not published out of the unpublished changes ([#765](https://github.com/sruja-ai/sruja/issues/765)) ([6d8ba5e](https://github.com/sruja-ai/sruja/commit/6d8ba5e8978958b9b80d4fa6c070ab2c25a5bd08))
* **review:** count unconfirmed values as values to confirm ([#698](https://github.com/sruja-ai/sruja/issues/698)) ([#756](https://github.com/sruja-ai/sruja/issues/756)) ([6ff32d2](https://github.com/sruja-ai/sruja/commit/6ff32d2b4227c42ddaa44b9e490e35d402216bc6))
* **review:** leave the focus alone when a person has moved on before the properties are drawn ([#798](https://github.com/sruja-ai/sruja/issues/798)) ([1dd0fcb](https://github.com/sruja-ai/sruja/commit/1dd0fcbb63a265f18c1a8069efff45edb980212a))
* **saving:** ignore key order when comparing a diagram between tabs ([#766](https://github.com/sruja-ai/sruja/issues/766)) ([dadcd4e](https://github.com/sruja-ai/sruja/commit/dadcd4e9ef8f799217e98bc3844c373390d3e52b)), closes [#689](https://github.com/sruja-ai/sruja/issues/689)
* **saving:** keep every refused version until its message is answered ([#787](https://github.com/sruja-ai/sruja/issues/787)) ([498b61a](https://github.com/sruja-ai/sruja/commit/498b61ad6cfeb9f481d4297f10eca42c5783b291))
* **saving:** offer this tab's version after a reload when another tab saved first ([#776](https://github.com/sruja-ai/sruja/issues/776)) ([3cb5a78](https://github.com/sruja-ai/sruja/commit/3cb5a78b73f8265d82a423653f5d4a68f9d8ee48)), closes [#775](https://github.com/sruja-ai/sruja/issues/775)
* **saving:** show the changed-in-another-tab card over an open Library ([#764](https://github.com/sruja-ai/sruja/issues/764)) ([71c506a](https://github.com/sruja-ai/sruja/commit/71c506a8174dc462447e5650abb8dd9d6df34cc0)), closes [#716](https://github.com/sruja-ai/sruja/issues/716)
* **share:** copy the notices file into the service image ([#781](https://github.com/sruja-ai/sruja/issues/781)) ([fb5f522](https://github.com/sruja-ai/sruja/commit/fb5f522e062bf88dfe5befe3f93e37124c4893ef))
* **share:** keep ended links from hiding discussions that wait ([#732](https://github.com/sruja-ai/sruja/issues/732)) ([#784](https://github.com/sruja-ai/sruja/issues/784)) ([4aae80a](https://github.com/sruja-ai/sruja/commit/4aae80a63ec9b648494e6eac57ea4a294563be38))
* **share:** keep the discussion open until the version it opens is on show ([#739](https://github.com/sruja-ai/sruja/issues/739)) ([1fb746f](https://github.com/sruja-ai/sruja/commit/1fb746fcf87e893f284b389a69b379753a63a994))
* **share:** keep what is being typed when a link opens ([#743](https://github.com/sruja-ai/sruja/issues/743)) ([3475cb3](https://github.com/sruja-ai/sruja/commit/3475cb3a638560f7d078a1d6cf6961cb21cb68ca))
* **share:** keep what is being typed when a version arrives ([#742](https://github.com/sruja-ai/sruja/issues/742)) ([2e72093](https://github.com/sruja-ai/sruja/commit/2e7209372420b00bd2fd6dcf337c09ae4aa5be81))
* **share:** limit review decisions per reviewer and let the owner of a restricted link review ([#772](https://github.com/sruja-ai/sruja/issues/772)) ([98470c1](https://github.com/sruja-ai/sruja/commit/98470c1c2b10a1ead17b2ccd5d0295a2c8974496)), closes [#233](https://github.com/sruja-ai/sruja/issues/233)
* **share:** record a copy's link before the copy is the open diagram ([#803](https://github.com/sruja-ai/sruja/issues/803)) ([67b0576](https://github.com/sruja-ai/sruja/commit/67b0576d1d4d681474973736d970772ec519fc31))
* **share:** say a link is up to date straight after a publish or a public link with evidence ([#786](https://github.com/sruja-ai/sruja/issues/786)) ([ab3f926](https://github.com/sruja-ai/sruja/commit/ab3f926e559f515b9b4b31c7709538962fff6a87))
* **share:** say what went wrong while a share link is on show ([#740](https://github.com/sruja-ai/sruja/issues/740)) ([460f832](https://github.com/sruja-ai/sruja/commit/460f832876d60a8ac374b23f2199a56fbda2eec7))
* **share:** show the watched-links dot once a saved sign-in is restored ([#754](https://github.com/sruja-ai/sruja/issues/754)) ([57c7c5f](https://github.com/sruja-ai/sruja/commit/57c7c5ff5c3fa8460ebc3350f66db8079d8b55e6))
* **startup:** open the newer save when another tab saves while the page starts ([#731](https://github.com/sruja-ai/sruja/issues/731)) ([6851344](https://github.com/sruja-ai/sruja/commit/68513441a8e9ba6db03ed723d05e8660cecb3520))
* **status:** keep the review button focused when a phone rotates ([#820](https://github.com/sruja-ai/sruja/issues/820)) ([7cda2d0](https://github.com/sruja-ai/sruja/commit/7cda2d0371c47d066522463209f081d01facb20f))
* **status:** show only other diagrams' questions beside phone review button ([#745](https://github.com/sruja-ai/sruja/issues/745)) ([78e12e4](https://github.com/sruja-ai/sruja/commit/78e12e48560dcc776863146cdedbe5f1e331bb8f))
* **ui:** keep the phone header at two rows while a diagram is edited ([#741](https://github.com/sruja-ai/sruja/issues/741)) ([5c28d6f](https://github.com/sruja-ai/sruja/commit/5c28d6f374916161e5149626e8140139f9ca3e99))
* **undo:** drop steps kept from before another tab's newer save ([#767](https://github.com/sruja-ai/sruja/issues/767)) ([c2ff442](https://github.com/sruja-ai/sruja/commit/c2ff442c210101a485dea12f7e645fd1e7d7af8b)), closes [#690](https://github.com/sruja-ai/sruja/issues/690)
* **undo:** go on past a step that another tab got in the way of ([#789](https://github.com/sruja-ai/sruja/issues/789)) ([330f41a](https://github.com/sruja-ai/sruja/commit/330f41a5ae2e0b3c20ae4a840e5d235d3fb283a2))
* **undo:** say why moving blocks to a new diagram cannot be undone ([#770](https://github.com/sruja-ai/sruja/issues/770)) ([c110136](https://github.com/sruja-ai/sruja/commit/c11013607df3312fdc8d3c6776db4f15db265dda)), closes [#755](https://github.com/sruja-ai/sruja/issues/755)
* **undo:** stop undo and redo of a step when another tab changed a diagram it touches ([#778](https://github.com/sruja-ai/sruja/issues/778)) ([939151b](https://github.com/sruja-ai/sruja/commit/939151be45f0896b8e13ce189839fb0f30417b50))
* **workspace:** identify partial deployment snapshots in Needs attention ([#840](https://github.com/sruja-ai/sruja/issues/840)) ([0daa268](https://github.com/sruja-ai/sruja/commit/0daa268bc064d91d4e6899530b3481e158e3d494))


### Performance Improvements

* **review:** check waiting links in batches without reading diagram bodies ([#813](https://github.com/sruja-ai/sruja/issues/813)) ([dc99113](https://github.com/sruja-ai/sruja/commit/dc99113a1f8bf31f3f466a6dc11c2cde96cf38f4)), closes [#771](https://github.com/sruja-ai/sruja/issues/771)
* **share:** keep the team discussion out of the startup files when it is switched on ([#737](https://github.com/sruja-ai/sruja/issues/737)) ([d64d41f](https://github.com/sruja-ai/sruja/commit/d64d41f867ee693213e4cbf8a60767904b999aa3))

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
