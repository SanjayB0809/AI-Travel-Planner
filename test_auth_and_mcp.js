const http = require('http');
const assert = require('assert');

// Helper to make HTTP requests
function httpRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(body); } catch (e) {}
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body,
          json
        });
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runTests() {
  console.log('🧪 Starting Automated Tests for Auth, SQLite, and MCP Server...\n');

  const HOST = '127.0.0.1';
  const PORT = 5000;

  // 1. Test Login with Demo Account (bcrypt check)
  console.log('1️⃣ Testing Login with bcrypt hash check (demo / password123)...');
  const loginRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { username: 'demo', password: 'password123' });

  assert.strictEqual(loginRes.statusCode, 200, 'Login HTTP status should be 200');
  assert.strictEqual(loginRes.json.success, true, 'Login should succeed');
  assert.ok(loginRes.json.token, 'JWT token should be returned on login');
  const demoToken = loginRes.json.token;
  console.log('  ✅ Login successful! JWT Token acquired.');

  // 2. Test Invalid Password
  console.log('\n2️⃣ Testing Invalid Password rejection...');
  const badLoginRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/login',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { username: 'demo', password: 'wrongpassword' });

  assert.strictEqual(badLoginRes.statusCode, 400, 'Bad login status should be 400');
  assert.strictEqual(badLoginRes.json.success, false, 'Bad login should fail');
  console.log('  ✅ Invalid password correctly rejected.');

  // 3. Test Registration & JWT issuance
  console.log('\n3️⃣ Testing User Registration & JWT generation...');
  const testUsername = `user_${Date.now()}`;
  const regRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/register',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    full_name: 'Test Explorer',
    email: `${testUsername}@example.com`,
    username: testUsername,
    password: 'mypassword123'
  });

  assert.strictEqual(regRes.statusCode, 200, 'Registration status should be 200');
  assert.strictEqual(regRes.json.success, true, 'Registration should succeed');
  assert.ok(regRes.json.token, 'JWT token should be returned on registration');
  const newUserToken = regRes.json.token;
  console.log('  ✅ Registration successful! New user JWT Token acquired.');

  // 4. Test Authenticated Web API
  console.log('\n4️⃣ Testing Web API Authentication (/api/user)...');
  const unauthApiRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/user',
    method: 'GET'
  });
  assert.strictEqual(unauthApiRes.statusCode, 401, 'Unauthenticated request should return 401');

  const authApiRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/user',
    method: 'GET',
    headers: { 'Authorization': `Bearer ${newUserToken}` }
  });
  assert.strictEqual(authApiRes.statusCode, 200, 'Authenticated API status should be 200');
  assert.strictEqual(authApiRes.json.username, testUsername, 'Authenticated user match');
  console.log(`  ✅ Web API verified JWT token for user: ${authApiRes.json.username}`);

  // 5. Test MCP Server Authentication (Without JWT token)
  console.log('\n5️⃣ Testing MCP Server WITHOUT JWT token...');
  const unauthMcpRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/mcp',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, { jsonrpc: '2.0', method: 'initialize', id: 1 });

  assert.strictEqual(unauthMcpRes.statusCode, 401, 'MCP request without JWT should return 401 Unauthorized');
  console.log('  ✅ MCP Server correctly rejected request without JWT token (401 Unauthorized).');

  // 6. Test MCP Server Authentication (With INVALID JWT token)
  console.log('\n6️⃣ Testing MCP Server WITH INVALID JWT token...');
  const badJwtMcpRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/mcp',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer bogus.jwt.token'
    }
  }, { jsonrpc: '2.0', method: 'initialize', id: 1 });

  assert.strictEqual(badJwtMcpRes.statusCode, 401, 'MCP request with fake JWT should return 401 Unauthorized');
  console.log('  ✅ MCP Server correctly rejected request with invalid JWT token (401 Unauthorized).');

  // 7. Test MCP Server WITH VALID JWT token (initialize method)
  console.log('\n7️⃣ Testing MCP Server WITH VALID JWT token (initialize)...');
  const validMcpInitRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/mcp',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${demoToken}`
    }
  }, { jsonrpc: '2.0', method: 'initialize', id: 1 });

  assert.strictEqual(validMcpInitRes.statusCode, 200, 'MCP initialize status should be 200');
  assert.strictEqual(validMcpInitRes.json.result.serverInfo.name, 'travel-planner-mcp');
  console.log(`  ✅ MCP Server initialized successfully for authenticated user: ${validMcpInitRes.json.result.authenticatedUser}`);

  // 8. Test MCP Tools List
  console.log('\n8️⃣ Testing MCP Server tools/list with valid JWT...');
  const mcpListRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/mcp',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${demoToken}`
    }
  }, { jsonrpc: '2.0', method: 'tools/list', id: 2 });

  assert.strictEqual(mcpListRes.statusCode, 200, 'tools/list status should be 200');
  const toolNames = mcpListRes.json.result.tools.map(t => t.name);
  console.log('  ✅ MCP Tools exposed:', toolNames.join(', '));
  assert.ok(toolNames.includes('list_recent_trips'));
  assert.ok(toolNames.includes('get_trip_by_id'));
  assert.ok(toolNames.includes('search_trips'));
  assert.ok(toolNames.includes('list_all_trips'));
  assert.ok(toolNames.includes('get_sheet_summary'));

  // 9. Test MCP Tool Execution (get_sheet_summary)
  console.log('\n9️⃣ Testing MCP Tool execution (get_sheet_summary)...');
  const mcpCallRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/mcp',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${demoToken}`
    }
  }, {
    jsonrpc: '2.0',
    method: 'tools/call',
    params: { name: 'get_sheet_summary', arguments: {} },
    id: 3
  });

  assert.strictEqual(mcpCallRes.statusCode, 200, 'tools/call status should be 200');
  const summaryContent = JSON.parse(mcpCallRes.json.result.content[0].text);
  assert.strictEqual(summaryContent.database, 'SQLite (travel_planner.db)');
  console.log(`  ✅ MCP Tool executed successfully! SQLite DB total trips: ${summaryContent.total_trips}`);

  // 10. Test Custom Key JWT Generation (/api/jwt/generate)
  console.log('\n🔟 Testing Custom Key JWT Generation (/api/jwt/generate)...');
  const customKey = 'custom-secret-key-xyz-999';
  const genJwtRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/jwt/generate',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username: 'tester',
    full_name: 'Custom Tester',
    email: 'tester@example.com',
    custom_key: customKey,
    expires_in: '1h',
    custom_claims: { role: 'tester_admin' }
  });

  assert.strictEqual(genJwtRes.statusCode, 200, 'Custom JWT generation status should be 200');
  assert.strictEqual(genJwtRes.json.success, true, 'JWT generation should succeed');
  assert.ok(genJwtRes.json.token, 'Generated custom token should exist');
  assert.strictEqual(genJwtRes.json.secretUsed, customKey, 'Secret used should match custom key');
  const customToken = genJwtRes.json.token;
  console.log('  ✅ Generated JWT signed with custom key:', customKey);

  // 11. Test Custom Key JWT Verification with MATCHING key (/api/jwt/verify)
  console.log('\n1️⃣1️⃣ Testing JWT Verification with MATCHING custom key...');
  const verifyValidRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/jwt/verify',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    token: customToken,
    custom_key: customKey
  });

  assert.strictEqual(verifyValidRes.statusCode, 200, 'Verification status should be 200');
  assert.strictEqual(verifyValidRes.json.valid, true, 'Token should be valid when using matching custom key');
  assert.strictEqual(verifyValidRes.json.status, 'VERIFIED');
  assert.strictEqual(verifyValidRes.json.payload.username, 'tester');
  assert.strictEqual(verifyValidRes.json.payload.role, 'tester_admin');
  console.log('  ✅ Verified custom key signature successfully!');

  // 12. Test Custom Key JWT Verification with WRONG key
  console.log('\n1️⃣2️⃣ Testing JWT Verification with MISMATCHED custom key...');
  const verifyInvalidRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/jwt/verify',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    token: customToken,
    custom_key: 'wrong-bogus-key-123'
  });

  assert.strictEqual(verifyInvalidRes.statusCode, 200, 'Verification status should be 200');
  assert.strictEqual(verifyInvalidRes.json.valid, false, 'Token should be invalid when using wrong key');
  assert.strictEqual(verifyInvalidRes.json.status, 'INVALID_SIGNATURE');
  console.log('  ✅ Correctly detected signature mismatch when using wrong secret key!');

  // 13. Test Live Auth Endpoint (/api/jwt/test-auth) with custom key token vs server token
  console.log('\n1️⃣3️⃣ Testing Live Auth Endpoint with custom key token vs system key token...');
  const liveAuthCustomRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/jwt/test-auth',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${customToken}`
    }
  });
  assert.strictEqual(liveAuthCustomRes.statusCode, 401, 'Server should reject token signed with untrusted custom key');
  console.log('  ✅ Live Auth correctly rejected token signed with untrusted custom key (401 Unauthorized).');

  const liveAuthSystemRes = await httpRequest({
    hostname: HOST,
    port: PORT,
    path: '/api/jwt/test-auth',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${demoToken}`
    }
  });
  assert.strictEqual(liveAuthSystemRes.statusCode, 200, 'Server should accept token signed with system secret key');
  assert.strictEqual(liveAuthSystemRes.json.success, true);
  console.log('  ✅ Live Auth accepted token signed with system secret key (200 OK)!');

  console.log('\n🎉 ALL VERIFICATION TESTS PASSED SUCCESSFULLY! 🚀\n');
}

// Execute tests
runTests().catch(err => {
  console.error('\n❌ Test failure:', err);
  process.exit(1);
});
