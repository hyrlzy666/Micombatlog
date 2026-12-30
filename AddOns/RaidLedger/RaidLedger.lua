-- MCL(micombatlog) for WoW Forever. Only the game writes the two log files.
local addon = ...
local frame = CreateFrame("Frame")
local db, inWorld, generation, lastWarning = nil, false, 0, nil
local cvar = "advancedCombatLogging"
local getCVar = C_CVar and C_CVar.GetCVar or GetCVar
local setCVar = C_CVar and C_CVar.SetCVar or SetCVar

local function say(message)
    print("|cff77e5c4MCL(micombatlog)|r  " .. message)
end

local function read(fn, ...)
    if type(fn) ~= "function" then return nil end
    local ok, value = pcall(fn, ...)
    if not ok then return nil end
    return value == true or value == 1 or value == "1"
end

local function logging(fn, on)
    if type(fn) ~= "function" then return false end
    if read(fn) == on then return true end
    if not pcall(fn, on) then return false end
    return read(fn) == on
end

local function advanced()
    if type(getCVar) ~= "function" then return nil end
    local ok, value = pcall(getCVar, cvar)
    if not ok or value == nil then return nil end
    return value == "1" or value == 1 or value == true
end

local function setAdvanced(on)
    if InCombatLockdown() or type(setCVar) ~= "function" then return false end
    return pcall(setCVar, cvar, on and "1" or "0") and advanced() == on
end

local function inRaid()
    local inside, kind = IsInInstance()
    if kind == nil then return nil end
    return inside and kind == "raid" or false
end

local function warn(message)
    if lastWarning ~= message then
        lastWarning = message
        say("|cffffc073" .. message .. "|r")
    end
end

local function sync()
    if not db or not inWorld then return end
    local raid = inRaid()
    if raid == nil then return end
    if raid and not db.disabled then
        local entering = not db.active
        db.active = true
        local ready = advanced()
        if ready == false and setAdvanced(true) then
            db.restoreAdvanced = true
            ready = true
            -- A running basic log needs a fresh header for advanced fields.
            if read(LoggingCombat) then logging(LoggingCombat, false) end
        end
        local combat = logging(LoggingCombat, true)
        local chat = logging(LoggingChat, true)
        if not combat or not chat then
            warn("未能开启" .. (not combat and "战斗日志" or "") .. (not chat and "聊天日志" or "") .. "。输入 /rll 查看状态。")
        elseif not ready then
            warn(InCombatLockdown() and "已开始记录，脱战后再开启高级模式。" or "高级模式未开启，请检查游戏设置。")
        else
            if entering or lastWarning then
                say("已开启高级战斗日志和聊天日志。离开团本后自动停止。")
            end
            lastWarning = nil
        end
    elseif db.active or db.restoreAdvanced then
        -- Remember the session through /reload and client reconnects. A
        -- normal login outside a raid does not disable unrelated logging.
        if db.active then
            local chat = logging(LoggingChat, false)
            local combat = logging(LoggingCombat, false)
            if not chat or not combat then
                warn("日志未完全关闭，请用 /rll 检查，必要时手动停止。")
                return
            end
            db.active = nil
            say("战斗日志和聊天日志已关闭。")
        end
        if db.restoreAdvanced then
            if advanced() == false or setAdvanced(false) then
                db.restoreAdvanced = nil
            else
                warn(InCombatLockdown() and "脱战后将恢复高级日志设置。" or "未能恢复高级日志设置，请检查游戏选项。")
                return
            end
        end
        lastWarning = nil
    end
end

local function recheck(delay)
    generation = generation + 1
    local ticket = generation
    C_Timer.After(delay, function()
        if ticket == generation then sync() end
    end)
end

local function state(value)
    if value == nil then return "未知" end
    return value and "|cff77e5c4开|r" or "|cffffc073关|r"
end

SLASH_RAIDLEDGER1 = "/raidledger"
SLASH_RAIDLEDGER2 = "/rll"
SLASH_RAIDLEDGER3 = "/mcl"
SlashCmdList.RAIDLEDGER = function(input)
    if not db then return end
    local cmd = (input or ""):lower():match("^%s*(.-)%s*$")
    if cmd == "off" then
        db.disabled = true
        sync()
    elseif cmd == "on" then
        db.disabled = nil
        sync()
    end
    say("自动记录 " .. state(not db.disabled) .. "  团本内 " .. state(inRaid()) ..
        "  高级模式 " .. state(advanced()) .. "  战斗日志 " .. state(read(LoggingCombat)) ..
        "  聊天日志 " .. state(read(LoggingChat)))
    say("/rll on 启用自动记录，/rll off 停用自动记录。")
end

frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("PLAYER_LEAVING_WORLD")
frame:RegisterEvent("ZONE_CHANGED_NEW_AREA")
frame:RegisterEvent("PLAYER_REGEN_ENABLED")
frame:RegisterEvent("ENCOUNTER_START")
frame:RegisterEvent("ENCOUNTER_END")
frame:SetScript("OnEvent", function(self, event, name)
    if event == "ADDON_LOADED" then
        if name ~= addon then return end
        if type(RaidLedgerLogDB) ~= "table" then RaidLedgerLogDB = {} end
        db = RaidLedgerLogDB
        self:UnregisterEvent("ADDON_LOADED")
    elseif event == "PLAYER_LEAVING_WORLD" then
        inWorld = false
        generation = generation + 1
    elseif event == "PLAYER_ENTERING_WORLD" then
        inWorld = true
        sync()
        recheck(1.5)
    elseif event == "ZONE_CHANGED_NEW_AREA" or event == "ENCOUNTER_END" then
        recheck(0.5)
    elseif event == "PLAYER_REGEN_ENABLED" then
        if db and (db.active or db.restoreAdvanced) then sync() end
    else
        sync()
    end
end)
