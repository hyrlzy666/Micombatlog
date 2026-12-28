-- From the project root: lua5.1 test/raidledger-addon.lua
local zone, locked, combat, chat, advanced = "none", false, false, false, "0"
local timers, messages, calls = {}, {}, {}
local frame
local function record(key)
    calls[#calls+1] = key
end
local function check(condition, message)
    assert(condition, message or "unexpected state")
end
local function fire(event, ...)
    assert(frame.registered[event], event)
    frame.handler(frame, event, ...)
end
local function flush()
    local saved = timers
    timers = {}
    for _, fn in ipairs(saved) do fn() end
end
function CreateFrame(kind)
    assert(kind == "Frame")
    frame = { registered = {} }
    function frame:RegisterEvent(name) self.registered[name] = true end
    function frame:UnregisterEvent(name) self.registered[name] = nil end
    function frame:SetScript(name, fn) assert(name == "OnEvent"); self.handler = fn end
    return frame
end
local output = print
function print(msg) messages[#messages+1] = msg end
C_Timer = { After = function(_, fn) timers[#timers+1] = fn end }
function IsInInstance() return zone ~= "none", zone end
function InCombatLockdown() return locked end
function LoggingCombat(value)
    if value ~= nil then combat = value; record("combat:"..tostring(value)) end
    return combat
end
function LoggingChat(value)
    if value ~= nil then chat = value; record("chat:"..tostring(value)) end
    return chat
end
C_CVar = {
    GetCVar = function(key) assert(key == "advancedCombatLogging"); return advanced end,
    SetCVar = function(key, value)
        assert(not locked and key == "advancedCombatLogging")
        advanced = value
        record("advanced:"..value)
    end,
}
local function reload()
    timers, SlashCmdList = {}, {}
    assert(loadfile("AddOns/RaidLedger/RaidLedger.lua"))("RaidLedger")
    fire("ADDON_LOADED", "Other")
    fire("ADDON_LOADED", "RaidLedger")
    fire("PLAYER_ENTERING_WORLD")
    flush()
end
local function travel(kind)
    fire("PLAYER_LEAVING_WORLD")
    zone = kind
    fire("PLAYER_ENTERING_WORLD")
    flush()
end
reload()
for _, kind in ipairs({"party","pvp","arena","scenario","none"}) do travel(kind) end
check(#calls==0, "unexpected logging outside raids")
travel("raid")
check(combat and chat and advanced=="1")
check(table.concat(calls,",")=="advanced:1,combat:true,chat:true")
fire("ENCOUNTER_START")
fire("ENCOUNTER_END")
fire("ZONE_CHANGED_NEW_AREA")
flush()
reload()
check(#calls==3, "unnecessary logging restart")
combat, chat = false, false
fire("ENCOUNTER_START")
check(combat and chat)
travel("party")
check(not combat and not chat and advanced=="0")
advanced, chat, combat = "1", true, true
reload()
check(chat and combat, "outside login stopped an unrelated log")
travel("raid")
travel("none")
check(not combat and not chat and advanced=="1")
locked, advanced = true, "0"
travel("raid")
check(combat and chat and advanced=="0")
locked = false
fire("PLAYER_REGEN_ENABLED")
check(advanced=="1" and combat and chat)
locked = true
travel("none")
check(not combat and not chat and advanced=="1")
locked = false
fire("PLAYER_REGEN_ENABLED")
check(advanced=="0")
travel("raid")
SlashCmdList.RAIDLEDGER("off")
check(not combat and not chat and advanced=="0")
reload()
check(not combat and not chat)
SlashCmdList.RAIDLEDGER("on")
check(combat and chat and advanced=="1")
local n = #calls
SlashCmdList.RAIDLEDGER("")
check(#calls==n)
zone="none"
fire("ZONE_CHANGED_NEW_AREA")
flush()
check(not combat and not chat and advanced=="0")
local log = LoggingChat
LoggingChat=nil
travel("raid")
check(combat and not chat)
LoggingChat=log
fire("ENCOUNTER_START")
check(chat)
fire("PLAYER_LEAVING_WORLD")
zone="none"
reload()
check(not chat and not combat and advanced=="0")
output("OK: Lua raid logging, reload, exit, restrictions, recovery and commands")
