import requests
import json

BASE_URL = "http://127.0.0.1:5000"

def print_test_result(test_name, response, expected_status):
    print(f"--- {test_name} ---")
    print(f"Status Code: {response.status_code}")
    try:
        print(f"Response: {json.dumps(response.json(), indent=2)}")
    except:
        print(f"Response: {response.text}")
    
    if response.status_code == expected_status:
        print("✅ TEST PASSED\n")
    else:
        print(f"❌ TEST FAILED (Expected {expected_status})\n")

# 1. Clear database (Optional, or just restart app if using in-memory SQLite)
# For this script, we assume a fresh start or we just look for specific conflicts.

# --- TEST CASE 1: Add a Valid Class ---
payload_1 = {
    "faculty_name": "Dr. Smith",
    "subject_code": "CS101",
    "room_number": "Room-A",
    "branch_semester": "CE_Sem4",
    "day": "Mon",
    "time_slot": "10:00-11:00"
}
response = requests.post(f"{BASE_URL}/add_class", json=payload_1)
print_test_result("Test 1: Add Valid Class", response, 201)

# --- TEST CASE 2: Faculty Collision ---
# Same Faculty (Dr. Smith), Same Time, Different Room
payload_2 = {
    "faculty_name": "Dr. Smith", 
    "subject_code": "CS102",
    "room_number": "Room-B", # Different room
    "branch_semester": "ME_Sem4",
    "day": "Mon",
    "time_slot": "10:00-11:00" # Same time
}
response = requests.post(f"{BASE_URL}/add_class", json=payload_2)
print_test_result("Test 2: Faculty Collision Check", response, 409)

# --- TEST CASE 3: Room Collision ---
# Different Faculty, Same Time, Same Room (Room-A)
payload_3 = {
    "faculty_name": "Prof. Jones",
    "subject_code": "ME101",
    "room_number": "Room-A", # This room is occupied by Dr. Smith
    "branch_semester": "ME_Sem4",
    "day": "Mon",
    "time_slot": "10:00-11:00" # Same time
}
response = requests.post(f"{BASE_URL}/add_class", json=payload_3)
print_test_result("Test 3: Room Collision Check", response, 409)

# --- TEST CASE 4: Different Time Slot (Should Succeed) ---
payload_4 = {
    "faculty_name": "Dr. Smith",
    "subject_code": "CS101",
    "room_number": "Room-A",
    "branch_semester": "CE_Sem4",
    "day": "Mon",
    "time_slot": "11:00-12:00" # Different time
}
response = requests.post(f"{BASE_URL}/add_class", json=payload_4)
print_test_result("Test 4: Different Time Slot", response, 201)