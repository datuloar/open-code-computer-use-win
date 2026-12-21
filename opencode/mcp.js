if (process.argv.length > 3 || process.argv[2] !== undefined && !['--team', '--window-team'].includes(process.argv[2]))
  throw Error('Expected no arguments, --team or --window-team');
if (process.argv[2] === '--window-team') {
  if (process.platform !== 'win32' || process.env.OPENCODE_CU_ROUTED || process.env.OPENCODE_CU_TEAM_KEY !== undefined)
    throw Error('Window teams require a separate Windows MCP connection');
  const { attachTeam } = await import('../src/browser-team.js');
  const { windowDriver } = await import('../src/window-team.js');
  const driver = windowDriver();
  try { await attachTeam(driver, process.stdin, process.stdout); }
  finally { await driver.close(); }
} else if (process.argv[2] === '--team') {
  const { serveTeam } = await import('../src/team-transport.js');
  await serveTeam();
} else {
  if (process.env.OPENCODE_CU_TEAM_KEY !== undefined) throw Error('A team key requires --team');
  const { serve } = await import(process.platform === 'darwin' ? '../src/macos.js' : '../src/mcp.js');
  serve();
}
