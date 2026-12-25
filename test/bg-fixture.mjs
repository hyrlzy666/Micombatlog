export const fixture=`
BiaoGe = {
 ["BDforever"] = {
  ["billLayoutVersion"]=2,
  ["raidRoster"]={["time"]=1798041600,["realm"]="测试服",["roster"]={"测试甲", -- [1]
   "测试乙","测试丙",},},
  ["boss1"]={
    ["zhuangbei1"]="|cffa335ee|Hitem:17075:0:0|h[放血者维斯卡格]|h|r",
    ["loot1"]={{["player"]="测试乙",["time"]=1798041600,["count"]=1,["itemID"]=17075,},},
    ["maijia1"]="测试甲", ["jine1"]="1200", ["qiankuan1"]=200,
  },
  ["boss11"]={["zhuangbei1"]="|Hitem:1|h[罚款]|h"},
 },
 ["BGNext"]={["currentSettlement"]={
  ["sourceRealm"]="测试服",["sourceFb"]="BDforever",["raidId"]="BDforever@1798041599",
  ["trades"]={
    {time=1798041610,player="测试甲",completed=true,status="complete",myGold=0,theirGold=1000,myItems={{itemId=17075,quantity=1}}},
    {time=1798041620,player="测试乙",completed=true,status="pending",myGold=300,theirGold=0},
    {time=1798041630,player="测试丙",completed=false,status="complete",myGold=999},
  },
 }},
}`
