const { serve } = await import(process.platform === 'darwin' ? '../src/macos.js' : '../src/mcp.js');
serve();
