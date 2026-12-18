#!/bin/zsh
# Launch Android Studio with the same Node/JDK environment used by the terminal.
# This is project-local; it does not change launchctl or system-wide PATH settings.
set -eu
project_root="${0:A:h:h}"
node_binary="${NODE_BINARY:-}"
if [[ -z "$node_binary" ]]; then
  node_binary="$(command -v node || true)"
fi
if [[ -z "$node_binary" ]]; then
  for candidate in /opt/homebrew/opt/node@24/bin/node /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$candidate" ]]; then node_binary="$candidate"; break; fi
  done
fi
if [[ -z "$node_binary" || ! -x "$node_binary" ]]; then
  print -u2 'Node.js was not found. Install Node 24 or set NODE_BINARY to its executable.'
  exit 1
fi
node_directory="${node_binary:h}"
export PATH="$node_directory:/opt/homebrew/bin:/usr/local/bin:$PATH"
java_home="$(/usr/libexec/java_home -v 21 2>/dev/null || true)"
if [[ -n "$java_home" ]]; then export JAVA_HOME="$java_home"; fi
print 'Opening the Android project with Node configured.'
print "Node: $node_binary"
print 'If Android Studio was already running with a missing Node PATH, quit it before using this launcher.'
launch_options=(--env "PATH=$PATH")
if [[ -n "$java_home" ]]; then launch_options+=(--env "JAVA_HOME=$java_home"); fi
/usr/bin/open "${launch_options[@]}" -a 'Android Studio' "$project_root/apps/mobile/android"
