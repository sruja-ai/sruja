#!/usr/bin/env node
// Starts the Sruja tool bundled with this plugin, after checking that Node is new enough for it.
// Written in syntax Node 18 can read, so an old Node is told which version it needs instead of
// failing on the import below. Run as: node <this file> <command> <args>, from the project folder.
// The tool reads the command from this process's arguments and sets the exit code itself.

// The build fills this in from the root package.json engines.node; the source copy says so until then.
var NODE_RANGE = '__SRUJA_NODE_RANGE__'

/**
 * Returns the one sentence to print when `version` is too old for `range`, or an empty string when
 * it is new enough. Only a `>=` range is understood, which is what the package uses: any other
 * shape, or a version it cannot read, refuses and names it rather than let a Node through.
 */
function nodeRefusal(range, version) {
  var needed = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(range).trim())
  var found = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(version).trim())
  var sentence = function (why) {
    return 'Sruja needs Node.js ' + range + ', and this is Node.js ' + version + ': ' + why + '.'
  }
  if (needed === null) return sentence('the launcher cannot read that version range')
  if (found === null) return sentence('the launcher cannot read this version')
  var foundParts = found.slice(1).map(Number)
  var neededParts = needed.slice(1).map(Number)
  for (var at = 0; at < 3; at++) {
    var have = foundParts[at] || 0
    var want = neededParts[at] || 0
    if (have !== want) return have < want ? sentence('install a newer Node.js and run the command again') : ''
  }
  return ''
}

var refusal = nodeRefusal(NODE_RANGE, process.versions.node)
if (refusal !== '') {
  process.stderr.write(refusal + '\n')
  process.exit(2)
}

import('../../../cli/sruja.js').catch(function (error) {
  process.stderr.write(String(error && error.stack ? error.stack : error) + '\n')
  process.exitCode = 2
})
