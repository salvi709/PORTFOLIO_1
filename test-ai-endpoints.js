/**
 * Test script for AI endpoints (validate & improve)
 * Usage: node test-ai-endpoints.js
 */

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:3000";

async function testEndpoint(action, payload) {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Testing: ${action.toUpperCase()}`);
  console.log(`${"=".repeat(60)}`);
  console.log("Payload:", JSON.stringify(payload, null, 2));
  
  try {
    const response = await fetch(`${BASE_URL}/api/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    
    const data = await response.json();
    
    console.log(`\nStatus: ${response.status}`);
    console.log("Response:", JSON.stringify(data, null, 2));
    
    // Check if AI is working
    if (action === "validate" || action === "improve") {
      if (data.aiAvailable === false) {
        console.log("\n⚠️  WARNING: AI is not available");
        console.log(`    Status: ${data.aiStatus || "unknown"}`);
        console.log(`    Error: ${data.error || data.feedback || "No error message"}`);
        return false;
      } else if (data.ok === true && data.aiStatus === "ok") {
        console.log("\n✅ AI is working correctly");
        return true;
      } else if (data.ok === false) {
        console.log("\n❌ Request failed");
        console.log(`    Error: ${data.error || "Unknown error"}`);
        return false;
      }
    }
    
    return true;
  } catch (err) {
    console.log(`\n❌ Request failed: ${err.message}`);
    return false;
  }
}

async function runTests() {
  console.log("AI Endpoints Test Suite");
  console.log(`Testing against: ${BASE_URL}`);
  console.log(`Time: ${new Date().toISOString()}`);
  
  const results = [];
  
  // Test 1: Ping endpoint
  results.push(await testEndpoint("ping", { action: "ping" }));
  
  // Test 2: Validate endpoint with relevant inquiry
  results.push(await testEndpoint("validate", {
    action: "validate",
    inquiryType: "Website development",
    message: "I need a React website built quickly. Can you help with frontend development and UI design?"
  }));
  
  // Test 3: Validate endpoint with brief inquiry (should suggest clarification)
  results.push(await testEndpoint("validate", {
    action: "validate",
    inquiryType: "UI/UX design",
    message: "need help"
  }));
  
  // Test 4: Improve endpoint
  results.push(await testEndpoint("improve", {
    action: "improve",
    inquiryType: "Video editing",
    message: "need video editing fast budget tight timeline 2 weeks"
  }));
  
  // Summary
  console.log(`\n${"=".repeat(60)}`);
  console.log("TEST SUMMARY");
  console.log(`${"=".repeat(60)}`);
  const passed = results.filter(Boolean).length;
  const total = results.length;
  console.log(`Passed: ${passed}/${total}`);
  
  if (passed === total) {
    console.log("\n✅ All tests passed!");
  } else {
    console.log("\n⚠️  Some tests failed. Check the output above.");
  }
  
  process.exit(passed === total ? 0 : 1);
}

runTests().catch(err => {
  console.error("Test suite failed:", err);
  process.exit(1);
});
