if (process.argv.length > 3 || process.argv[2] !== undefined && process.argv[2] !== '--team')
  throw Error('Expected no arguments or --team');
if (process.argv[2] === '--team') {
  const { serveTeam } = await import('../src/team-transport.js');
  await serveTeam();
} else {
  if (process.env.OPENCODE_CU_TEAM_KEY !== undefined) throw Error('A team key requires --team');
  const { serve } = await import(process.platform === 'darwin' ? '../src/macos.js' : '../src/mcp.js');
  serve();
}
