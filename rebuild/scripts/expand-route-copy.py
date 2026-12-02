#!/usr/bin/env python3
"""Expand route detail copy into sections[] for tour body template. Run from repo root."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EN = ROOT / "locales" / "en.json"
SL = ROOT / "locales" / "sl.json"


def S(title, body, body2=""):
 return {"title": title, "body": body, "body2": body2}


# Full EN + SL narrative packs keyed by slug
COPY = {
 "kamnicanka": {
 "en": {
 "lede": "Castles, churches and the arboretum at Volčji Potok, on an almost flat loop to Kamnik.",
 "intro": "Kamničanka is the easy day of the Kranjska roža. You cross Slovenia’s only cycle bridge over a motorway, near Voglje, ride through the fields to Kamnik’s old town, stop at Arboretum Volčji Potok and come home on forest gravel and quiet roads. It is 70 km, but with only 254 m of climbing.",
 "sections": [
 S(
 "Across the plain to Kamnik",
 "Ride through Šenčur to Adergas and its Church of the Annunciation, then past the Češnjevek ponds, Strmol Castle and the village of Grad near Cerklje. None of these stops asks for a hard climb.",
 "Komenda brings you to the edge of Kamnik. The old town is the natural place for lunch before the second half.",
 ),
 S(
 "Arboretum, gravel and home",
 "Through Šmarca you reach Arboretum Volčji Potok, which is worth a proper stop. Radomlje and Mengeš then lead you on to Vodice.",
 "From Vodice to Voglje the surface is good gravel through quiet forest. The last part back into Kranj is flat, on well kept road.",
 ),
 S(
 "Before you go",
 "With so little climbing, this is a good first day in Gorenjska and a good warm up before Blejčanka.",
 "Open the route in Zyflow to find a café in Kamnik or a charger on the way.",
 ),
 ],
 },
 "sl": {
 "lede": "Gradovi, cerkve in Arboretum Volčji Potok, na skoraj ravnem krogu do Kamnika.",
 "intro": "Kamničanka je lahek dan Kranjske rože. Pri vasi Voglje prečkaš edini kolesarski most nad avtocesto v Sloveniji, se čez polja odpelješ do starega Kamnika, se ustaviš v Arboretumu Volčji Potok in se vrneš po gozdnem makadamu in mirnih cestah. Kilometrov je 70, vzpona pa le 254 m.",
 "sections": [
 S(
 "Čez ravnino do Kamnika",
 "Skozi Šenčur pelješ do Adergasa in cerkve Marijinega oznanjenja, nato mimo jezerc Češnjevek, gradu Strmol in vasi Grad pri Cerkljah. Za noben od teh postankov ni treba v hud klanec.",
 "Komenda te pripelje na rob Kamnika. Staro mestno jedro je naraven kraj za kosilo pred drugo polovico.",
 ),
 S(
 "Arboretum, makadam in domov",
 "Prek Šmarce prideš do Arboretuma Volčji Potok, ki je vreden pravega postanka. Nato te Radomlje in Mengeš pripeljejo do Vodic.",
 "Od Vodic do vasi Voglje pelješ po dobrem makadamu skozi miren gozd. Zadnji del do Kranja je raven, po urejeni cesti.",
 ),
 S(
 "Preden se odpraviš",
 "Ker je vzpona tako malo, je to dober prvi dan na Gorenjskem in dobra priprava na Blejčanko.",
 "Pot odpri v Zyflow, da najdeš kavarno v Kamniku ali polnilnico ob poti.",
 ),
 ],
 },
 },
 "blejcanka": {
 "en": {
 "lede": "Over Jamnik to Kropa and Lake Bled, then home through Radovljica’s old town.",
 "intro": "Blejčanka starts with a climb. From the centre of Kranj you ride up towards Jamnik, and after a few kilometres the view opens to the Karavanke and the Kamnik Alps. Then you drop into Kropa, roll on to the lake at Bled and come home through Radovljica. Of the Kranj rides in the Kranjska roža, it is the longest.",
 "sections": [
 S(
 "Over Jamnik to Kropa",
 "Leave Kranj and the road soon tilts up towards Jamnik. The climbing comes early, and so does the reward: from the top you look across to the Karavanke and the Kamnik Alps.",
 "The descent takes you into Kropa, known for its decorative ironwork since the 14th century. It is a good place for a first break before the lake.",
 ),
 S(
 "Bled, then Radovljica",
 "At Bled the route meets the lake, with the castle on its cliff above. This is the natural place for a long stop.",
 "From Bled you ride on to Radovljica and its old town, the last stop before the run back to Kranj. By now the climb to Jamnik is far behind you.",
 ),
 S(
 "Before you set off",
 "It is a full day, so plan your food: Kropa, Bled and Radovljica are the three obvious stops. On an e-bike, 79 km with 944 m of climbing needs a full battery or a charging stop on the way.",
 "Open the route in Zyflow before you leave to see places to eat, water and chargers along the line.",
 ),
 ],
 },
 "sl": {
 "lede": "Čez Jamnik v Kropo in do Blejskega jezera, domov pa skozi staro Radovljico.",
 "intro": "Blejčanka se začne z vzponom. Iz središča Kranja kreneš proti Jamniku in po nekaj kilometrih se ti odpre pogled na Karavanke in Kamniške Alpe. Nato se spustiš v Kropo, nadaljuješ do jezera na Bledu in se vrneš skozi Radovljico. Med kranjskimi turami Kranjske rože je najdaljša.",
 "sections": [
 S(
 "Čez Jamnik v Kropo",
 "Iz Kranja gre cesta kmalu navkreber proti Jamniku. Vzpon pride zgodaj, z njim pa tudi nagrada: z vrha gledaš proti Karavankam in Kamniškim Alpam.",
 "Spust te pripelje v Kropo, ki je že od 14. stoletja središče umetelnega kovaštva. Tu je dober kraj za prvi postanek pred jezerom.",
 ),
 S(
 "Bled, nato Radovljica",
 "Na Bledu pot pride do jezera, nad katerim na pečini stoji grad. To je pravi kraj za daljši postanek.",
 "Z Bleda nadaljuješ do Radovljice in njenega starega mestnega jedra, zadnjega postanka pred vožnjo nazaj v Kranj. Vzpon na Jamnik je takrat že daleč za tabo.",
 ),
 S(
 "Preden se odpraviš",
 "To je celodnevna tura, zato načrtuj hrano: Kropa, Bled in Radovljica so trije naravni postanki. Z e-kolesom za 79 km in 944 m vzpona potrebuješ polno baterijo ali postanek za polnjenje.",
 "Pot pred odhodom odpri v Zyflow in poglej, kje so ob njej lokali, pitna voda in polnilnice.",
 ),
 ],
 },
 },
 "jezerjanka": {
 "en": {
 "lede": "Up the Kokra valley to Jezersko and its mountain lake, then back down to Kranj.",
 "intro": "Jezerjanka leaves the towns behind. You start on Maistrov trg in Kranj, pass Brdo park and drop to the start of the Kokra canyon, then follow the river to Preddvor. From there the valley narrows and the road winds up to Jezersko. You turn for home with the mountains at your back.",
 "sections": [
 S(
 "Along the Kokra to Preddvor",
 "The first part is gentle. A learning trail runs along the Kokra at the start of the canyon, and Preddvor is a good place for a break.",
 "Past Lake Črnava the road turns into the narrow valley towards Jezersko, and this is where the climbing starts.",
 ),
 S(
 "Jezersko and Planšarsko jezero",
 "At the top Jezersko opens out: meadows, farms and the walls of the Kamnik and Savinja Alps around them. It was Slovenia’s first mountaineering village, and Planšarsko jezero, the small lake in the valley, is the place to stop.",
 "From here you ride back down the Kokra valley. It is mostly downhill to Preddvor, so take your long break at the top.",
 ),
 S(
 "Plan your stops",
 "Carry food and water for the climb up the valley, and plan lunch in Jezersko or Preddvor.",
 "Staying the night? Jezersko has short rides of its own, such as Mali vrh and Ravenska Kočna. Open them in Zyflow with places to eat on the same map.",
 ),
 ],
 },
 "sl": {
 "lede": "Ob Kokri do Jezerskega in Planšarskega jezera, nato po dolini nazaj v Kranj.",
 "intro": "Jezerjanka pusti mesta za sabo. Začneš na Maistrovem trgu v Kranju, mimo parka Brdo se spustiš na začetek kanjona Kokre in ob reki pripelješ do Preddvora. Od tam se dolina zoži in cesta se vije navzgor do Jezerskega. Domov se vrneš z gorami za hrbtom.",
 "sections": [
 S(
 "Ob Kokri do Preddvora",
 "Prvi del je blag. Ob Kokri na začetku kanjona teče učna pot, Preddvor pa je dober kraj za postanek.",
 "Za jezerom Črnava cesta zavije v ozko dolino proti Jezerskemu in tu se začne vzpon.",
 ),
 S(
 "Jezersko in Planšarsko jezero",
 "Na vrhu se Jezersko odpre: travniki, kmetije in okrog njih stene Kamniško-Savinjskih Alp. Bilo je prva slovenska gorniška vas, Planšarsko jezero v dolini pa je pravi kraj za postanek.",
 "Od tu se po dolini Kokre vrneš navzdol. Do Preddvora gre večinoma navzdol, zato si daljši počitek privošči na vrhu.",
 ),
 S(
 "Načrtuj postanke",
 "Za vzpon po dolini vzemi s sabo hrano in vodo, kosilo pa načrtuj na Jezerskem ali v Preddvoru.",
 "Ostaneš čez noč? Jezersko ima svoje kratke ture, na primer do Malega vrha in v Ravensko Kočno. V Zyflow jih odpreš skupaj z lokali na isti karti.",
 ),
 ],
 },
 },
 "ljubljancanka": {
 "en": {
 "lede": "Along the Sava and over Topol nad Katarino to Ljubljana, home past Smlednik Castle.",
 "intro": "Ljubljančanka takes you from Kranj to the capital. You cross Delavski most, follow the right bank of the Sava to Zbilje and climb to Topol nad Katarino for a view before you descend towards Ljubljana. After time in the city, with Ljubljana Castle and Tivoli Park, you ride back to Kranj past Smlednik Castle.",
 "sections": [
 S(
 "Along the Sava to Topol",
 "From the centre of Kranj cross Delavski most and ride along the right bank of the Sava all the way to Zbilje. Turn there towards Goričane and on past the village of Sora.",
 "The climb to Topol nad Katarino is not long, winds through cool shade and ends with a fine view. The descent into the Gradaščica valley is demanding, so take it carefully.",
 ),
 S(
 "Ljubljana and back",
 "In Ljubljana, Tivoli Park and Ljubljana Castle are the two stops not to miss. This is Plečnik’s Ljubljana, so leave time to walk around.",
 "The way home runs north past Smlednik Castle to Kranj.",
 ),
 S(
 "Plan your stops",
 "City streets are busier than the rest of the route, so take the centre slowly.",
 "Open Ljubljančanka in Zyflow to find a place to eat in Ljubljana and a charger for the ride home.",
 ),
 ],
 },
 "sl": {
 "lede": "Ob Savi in čez Topol nad Katarino v Ljubljano, domov pa mimo gradu Smlednik.",
 "intro": "Ljubljančanka te iz Kranja pripelje v prestolnico. Čez Delavski most se odpelješ ob desnem bregu Save do Zbilj in se povzpneš na Topol nad Katarino, kjer se ti odpre razgled, preden se spustiš proti Ljubljani. Po ogledu mesta, z Ljubljanskim gradom in parkom Tivoli, se mimo gradu Smlednik vrneš v Kranj.",
 "sections": [
 S(
 "Ob Savi na Topol",
 "Iz središča Kranja prečkaj Delavski most in ob desnem bregu Save pelji vse do Zbilj. Tam zavij proti Goričanam in naprej mimo vasi Sora.",
 "Vzpon na Topol nad Katarino ni dolg, vije se v prijetnem hladu in se konča s čudovitim razgledom. Spust v dolino Gradaščice je zahteven, zato ga vzemi previdno.",
 ),
 S(
 "Ljubljana in nazaj",
 "V Ljubljani sta park Tivoli in Ljubljanski grad postanka, ki ju ne izpusti. To je Plečnikova Ljubljana, zato si vzemi čas za sprehod.",
 "Pot domov te proti severu pelje mimo gradu Smlednik do Kranja.",
 ),
 S(
 "Načrtuj postanke",
 "Mestne ulice so bolj prometne kot preostanek poti, zato skozi središče pelji počasi.",
 "Ljubljančanko odpri v Zyflow in poišči kraj za kosilo v Ljubljani ter polnilnico za pot domov.",
 ),
 ],
 },
 },
 "locanka": {
 "en": {
 "lede": "Over Sedlo and Stari vrh to medieval Škofja Loka, and back to Kranj.",
 "intro": "Ločanka is shorter than Blejčanka, but it climbs more for every kilometre. You leave Kranj over the Kokra canyon and Delavski most, climb to Sedlo under Jošt, drop into the Selca valley and take on the long climb to Stari vrh. Then comes Škofja Loka, with its old town and Loka Castle above it. Crngrob and Visoko Manor are on the route too.",
 "sections": [
 S(
 "Over Sedlo to the Selca valley",
 "Cross the bridge over the Kokra canyon, turn right over Delavski most into Stražišče and climb to Sedlo, under Jošt above Kranj.",
 "A descent takes you into the Selca valley. Turn there towards Bukovica for the climb to Stari vrh, a popular ski area. It is a long climb, and the views make it worth it.",
 ),
 S(
 "Škofja Loka and Crngrob",
 "Škofja Loka is one of the best preserved medieval towns in Slovenia, with Loka Castle above the old centre. It is the place for a long lunch.",
 "Crngrob and Visoko Manor are the other two stops on the route before quieter roads take you back to Kranj.",
 ),
 S(
 "Before you go",
 "With 930 m of climbing in 64 km, give it the whole day.",
 "Open Ločanka in Zyflow to find a café in Škofja Loka’s old town and the quieter roads home.",
 ),
 ],
 },
 "sl": {
 "lede": "Čez Sedlo in Stari vrh v srednjeveško Škofjo Loko in nazaj v Kranj.",
 "intro": "Ločanka je krajša od Blejčanke, a ima več vzpona na vsak kilometer. Iz Kranja se čez kanjon Kokre in Delavski most povzpneš na Sedlo pod Joštom, se spustiš v Selško dolino in se lotiš dolgega vzpona na Stari vrh. Nato pride Škofja Loka s starim mestnim jedrom in Loškim gradom nad njim. Ob poti sta tudi Crngrob in dvorec Visoko.",
 "sections": [
 S(
 "Čez Sedlo v Selško dolino",
 "Prečkaj most čez kanjon Kokre, zavij desno čez Delavski most v Stražišče in se povzpni na Sedlo pod Joštom nad Kranjem.",
 "Spust te pripelje v Selško dolino. Tam se obrni proti Bukovici in na Stari vrh, priljubljeno smučišče. Vzpon je dolg, razgledi pa so vredni truda.",
 ),
 S(
 "Škofja Loka in Crngrob",
 "Škofja Loka je eno najbolje ohranjenih srednjeveških mest v Sloveniji, nad starim jedrom pa stoji Loški grad. Tu je pravi kraj za daljše kosilo.",
 "Crngrob in dvorec Visoko sta druga dva postanka na poti, preden te mirnejše ceste pripeljejo nazaj v Kranj.",
 ),
 S(
 "Preden se odpraviš",
 "Z 930 m vzpona na 64 km si zanjo vzemi ves dan.",
 "Ločanko odpri v Zyflow, da najdeš kavarno v starem jedru Škofje Loke in mirnejše ceste domov.",
 ),
 ],
 },
 },
 "trzicanka": {
 "en": {
 "lede": "From Kranj to the old craft town of Tržič, and home along the Gorenjska balcony.",
 "intro": "Tržičanka heads north from Kranj to the foot of the Karavanke. You leave Glavni trg past Prešeren’s grove, drop into the Kokra canyon and ride past Brdo park and under Storžič to Tržič. From there the route runs along the Gorenjska balcony, past Kamen Castle, Begunje and Brezje, before it loops back to Kranj.",
 "sections": [
 S(
 "From Kranj to Tržič",
 "From Glavni trg ride over Maistrov trg past Prešeren’s grove and down into the Kokra canyon, which winds through old Kranj.",
 "Past Brdo park the route follows the foot of Storžič to Tržič, a town that has lived from its crafts since Roman times. It is the natural place for a break.",
 ),
 S(
 "Along the Gorenjska balcony",
 "After Tržič you ride along the Gorenjska balcony, a stretch named for its views.",
 "Kamen Castle, Begunje na Gorenjskem and Brezje are the stops on the way before the loop brings you back to Kranj.",
 ),
 S(
 "Before you go",
 "Tržič has its own signed K routes, from the easy Pot treh zvonov to the climb up Ljubelj. If you stay the night, one of them makes a good second day.",
 "Open the route in Zyflow to find a café in Tržič, and a charger if you ride an e-bike.",
 ),
 ],
 },
 "sl": {
 "lede": "Iz Kranja v obrtniški Tržič in nazaj po gorenjskem balkonu.",
 "intro": "Tržičanka iz Kranja zavije proti severu, do vznožja Karavank. Z Glavnega trga se mimo Prešernovega gaja spustiš v kanjon Kokre ter mimo parka Brdo in pod Storžičem pripelješ v Tržič. Od tam pot teče po gorenjskem balkonu mimo gradu Kamen, Begunj in Brezij, preden te krog pripelje nazaj v Kranj.",
 "sections": [
 S(
 "Iz Kranja v Tržič",
 "Z Glavnega trga pelješ čez Maistrov trg mimo Prešernovega gaja in se spustiš v kanjon Kokre, ki se vije skozi stari Kranj.",
 "Za parkom Brdo pot teče pod obronki Storžiča do Tržiča, mesta, kjer so obrti ljudem dajale kruh že od rimskih časov. Tu je naraven kraj za postanek.",
 ),
 S(
 "Po gorenjskem balkonu",
 "Za Tržičem pelješ po gorenjskem balkonu, ki je ime dobil po razgledih.",
 "Grad Kamen, Begunje na Gorenjskem in Brezje so postanki na poti, preden se krog sklene v Kranju.",
 ),
 S(
 "Preden se odpraviš",
 "Tržič ima svoje označene ture K, od lahke Poti treh zvonov do vzpona na Ljubelj. Če ostaneš čez noč, je ena od njih dober drugi dan.",
 "Pot odpri v Zyflow, da najdeš kavarno v Tržiču in polnilnico, če pelješ z e-kolesom.",
 ),
 ],
 },
 },
 "k35-prelaz-ljubelj": {
 "en": {
 "lede": "Thirteen hairpins up the old Ljubelj road, closed to cars, to the hut on the pass.",
 "intro": "K35 climbs to the Ljubelj pass on the old road, Europe’s oldest road pass. You start in the centre of Tržič, ride up through Podljubelj and along a short, busy stretch of main road, then turn onto the old road before the tunnel. The last 300 metres of height are very steep in places. At the top you rest at the hut, then ride back down the same way.",
 "sections": [
 S(
 "Tržič to the tunnel",
 "Start opposite the bus station in Tržič and ride north through the old town towards Podljubelj. Past the village, carry on to Lajb and onto a gravel road that runs beside the main road towards Ljubelj.",
 "Where it joins the main road, ride on to the car park before the tunnel. The main road is very busy, so take great care here.",
 ),
 S(
 "The old pass road",
 "Before the tunnel a gravel road turns right towards the pass. This is the old road with its thirteen hairpins, closed to cars, and you share it with hikers.",
 "Rest and eat at the hut on the pass. Coming down, you ride partly on the main road and partly on side roads to Lajb, then on the local road back to Tržič.",
 ),
 S(
 "Before you go",
 "Check that the hut is open before you set off: it is your food stop at the top. Bring a layer for the descent.",
 "Open K35 in Zyflow to follow the turns off the main road.",
 ),
 ],
 },
 "sl": {
 "lede": "Trinajst serpentin po stari cesti na Ljubelj, zaprti za avtomobile, do koče na prelazu.",
 "intro": "K35 se po stari cesti povzpne na prelaz Ljubelj, najstarejši cestni prelaz v Evropi. Začneš v središču Tržiča, pelješ skozi Podljubelj in po kratkem, prometnem odseku glavne ceste, pred predorom pa zaviješ na staro cesto. Zadnjih 300 višinskih metrov je ponekod zelo strmih. Na vrhu počiješ v koči in se po isti cesti spustiš nazaj.",
 "sections": [
 S(
 "Iz Tržiča do predora",
 "Začneš nasproti avtobusne postaje v Tržiču in se skozi mestno jedro odpelješ proti severu, proti Podljubelju. Za vasjo nadaljuj do Lajba in na makadamsko cesto, ki teče ob glavni cesti proti Ljubelju.",
 "Ko se priključi glavni cesti, pelji do parkirišča pred predorom. Glavna cesta je zelo prometna, zato bodi tu skrajno previden.",
 ),
 S(
 "Stara cesta na prelaz",
 "Pred predorom se desno odcepi makadamska cesta proti prelazu. To je stara cesta s trinajstimi serpentinami, zaprta za avtomobile, deliš pa si jo s pohodniki.",
 "V koči na prelazu se okrepčaj in odpočij. Navzdol pelješ deloma po glavni cesti in deloma po stranskih poteh do Lajba, od tam pa po lokalni cesti nazaj v Tržič.",
 ),
 S(
 "Preden se odpraviš",
 "Preveri, ali je koča odprta: na vrhu je tvoj postanek za hrano. Za spust vzemi dodatno plast.",
 "Odpri K35 v Zyflow in sledi zavojem z glavne ceste.",
 ),
 ],
 },
 },
 "k11-planine-pod-kosuto": {
 "en": {
 "lede": "Through Dovžanova soteska to three alpine pastures under Košuta, with food on the way.",
 "intro": "K11 is the big day in Tržič. You ride out through the Dovžanova soteska gorge to Jelendol and Medvodje, climb into the forest and then link three pastures under the Košuta ridge: Pungrat, Šija and Kofce. The way down drops to Ravne and back through the gorge to town. With 1,740 m of climbing, give it the whole day.",
 "sections": [
 S(
 "Through the gorge to Medvodje",
 "Leave Tržič north-east towards Lom and ride straight on at Slap into Dovžanova soteska, where the climbing starts. From Dolina to Jelendol it eases off and runs in the shade along the Tržiška Bistrica.",
 "Below the Born manor in Jelendol, gravel takes you up the valley to Medvodje. Turn left there for Košutnik. The climb is steep in places, then a pleasant stretch runs through the forest.",
 ),
 S(
 "Pungrat, Šija and Kofce",
 "At the turn for Pungrat and Šija go right, and after a kilometre and a half you reach planina Pungrat, where you can eat in summer. Soon after, on the way to Šija, you reach the highest point of the tour. The scout lodge at Šija is the place for a longer break.",
 "A rough logging track leads over planina Ilovica to Kofce, where there is food and drink too. The descent starts below the mountain hut at Kofce and drops towards Ravne, then forest roads bring you back to Jelendol and through the gorge to Tržič.",
 ),
 S(
 "Before you go",
 "Cattle graze on the pastures in summer: close every gate behind you and ride slowly past the animals.",
 "Pungrat, Šija and Kofce are your food stops, so check they are open before a long day. Open K11 in Zyflow to keep the line in view in the forest.",
 ),
 ],
 },
 "sl": {
 "lede": "Skozi Dovžanovo sotesko do treh planin pod Košuto, s hrano na poti.",
 "intro": "K11 je velik dan v Tržiču. Skozi Dovžanovo sotesko se odpelješ v Jelendol in Medvodje, se povzpneš v gozd in nato povežeš tri planine pod grebenom Košute: Pungrat, Šijo in Kofce. Spust te pripelje proti Ravnam in skozi sotesko nazaj v mesto. S 1740 m vzpona si zanj vzemi ves dan.",
 "sections": [
 S(
 "Skozi sotesko v Medvodje",
 "Iz Tržiča se odpelji proti severovzhodu, v smeri Loma, in na Slapu nadaljuj naravnost v Dovžanovo sotesko, kjer se začne vzpon. Od Doline do Jelendola se pot prijetno izravna in teče v senci ob Tržiški Bistrici.",
 "Pod Bornovo graščino v Jelendolu te makadam pelje po dolini do Medvodja. Tam zavij levo proti Košutniku. Vzpon je ponekod strm, nato pa sledi prijeten del po gozdu.",
 ),
 S(
 "Pungrat, Šija in Kofce",
 "Na odcepu za Pungrat in Šijo zavij desno in po kilometru in pol si na planini Pungrat, kjer se poleti lahko okrepčaš. Kmalu zatem na poti proti Šiji dosežeš najvišjo točko ture. V Taborniškem domu Šija si privošči daljši postanek.",
 "Vlaka te prek planine Ilovica pripelje na Kofce, kjer prav tako poskrbijo za lačne in žejne. Spust se začne pod planinskim domom na Kofcah in pelje proti Ravnam, nato pa te gozdne ceste vrnejo v Jelendol in skozi sotesko v Tržič.",
 ),
 S(
 "Preden se odpraviš",
 "Poleti se na planinah pase živina: za sabo zapri vsako leso in mimo živali pelji počasi.",
 "Pungrat, Šija in Kofce so tvoji postanki za hrano, zato pred dolgim dnem preveri, ali so odprti. V Zyflowu imaš pot ves čas pred sabo, tudi v gozdu.",
 ),
 ],
 },
 },
 "k16-trzic-jezersko": {
 "en": {
 "lede": "From Tržič over a saddle by the border to Jezersko, one way, on quiet forest roads.",
 "intro": "K16 takes you from one valley to the next. From Tržič you ride through Dovžanova soteska to Medvodje, circle Bukov hrib, climb to a saddle right by the Austrian border and come down past the old Pečovnik guard post to Spodnje Jezersko. The route ends there, so plan your way home before you start.",
 "sections": [
 S(
 "From Tržič to Medvodje",
 "The start is the same as K11: through Dovžanova soteska, then gently along the Tržiška Bistrica to Jelendol and up the gravel valley to Medvodje.",
 "Ride straight on in Medvodje and turn right after 1.1 km towards Bukov hrib. A scenic road takes you around it, then comes just under 5 km more of climbing before you leave the road and follow the mountain signs up to the saddle.",
 ),
 S(
 "Over the saddle to Jezersko",
 "From the saddle, close to the border, follow the forest path that crosses the slope towards Pečovnik. Do not take the marked path down to the right towards Jezersko.",
 "You come down to the remains of the Pečovnik guard post, where a forest road starts. It takes you past an old tufa quarry down to Spodnje Jezersko, where the route ends.",
 ),
 S(
 "Check before you ride",
 "Visit Tržič has warned that fallen trees make the route hard to get through, and advises against riding it for now. Check their page before you go.",
 "K16 is one way. Arrange a lift back from Spodnje Jezersko, or ride home by road through Preddvor, Golnik and Križe, about 35 km more.",
 ),
 ],
 },
 "sl": {
 "lede": "Iz Tržiča čez sedlo ob meji na Jezersko, v eno smer, po mirnih gozdnih poteh.",
 "intro": "K16 te pelje iz ene doline v drugo. Iz Tržiča skozi Dovžanovo sotesko prideš do Medvodja, obkrožiš Bukov hrib, se povzpneš na sedlo tik ob avstrijski meji in se mimo ostankov karavle Pečovnik spustiš na Spodnje Jezersko. Tam se tura konča, zato pot domov načrtuj, preden se odpraviš.",
 "sections": [
 S(
 "Iz Tržiča do Medvodja",
 "Začetek je enak kot pri K11: skozi Dovžanovo sotesko, nato blago ob Tržiški Bistrici do Jelendola in po makadamu po dolini do Medvodja.",
 "V Medvodju pelji naravnost in po 1,1 km zavij desno proti Bukovemu hribu. Razgledna cesta ga obkroži, nato sledi še slabih 5 km vzpona, preden zapustiš cesto in po planinskih smerokazih kreneš na sedlo.",
 ),
 S(
 "Čez sedlo na Jezersko",
 "S sedla, čisto blizu meje, sledi gozdni poti, ki preči pobočje proti Pečovniku. Ne zavij po markirani poti desno navzdol proti Jezerskemu.",
 "Spustiš se do ostankov karavle Pečovnik, kjer se začne gozdna cesta. Ta te mimo opuščenega kamnoloma lehnjaka pripelje na Spodnje Jezersko, kjer se tura konča.",
 ),
 S(
 "Pred vožnjo preveri",
 "Visit Tržič opozarja, da je pot zaradi podrtega drevja težko prehodna, in vožnjo zaenkrat odsvetuje. Pred odhodom preveri njihovo stran.",
 "K16 vodi v eno smer. Dogovori se za prevoz s Spodnjega Jezerskega ali se domov vrni po cesti čez Preddvor, Golnik in Križe, kar je še okrog 35 km.",
 ),
 ],
 },
 },
 "k21-dom-pod-storzicem": {
 "en": {
 "lede": "Up the Lom valley to the hut under Storžič, then back down the same way.",
 "intro": "K21 has one goal: Planinski dom pod Storžičem. From Tržič you climb to the village of Lom pod Storžičem, ride through the wide upper valley with Storžič ahead and finish on a forest road along the stream. After a break at the hut you roll back down the way you came.",
 "sections": [
 S(
 "To Lom pod Storžičem",
 "Leave Tržič towards Lom and turn right at Slap. The first steeper stretch takes you up to the village of Lom pod Storžičem.",
 "Ride on past St Catherine’s church towards Grahovše. The upper valley is wider and flatter, with Bela peč, Javornik and Storžič in view.",
 ),
 S(
 "The last 2.6 km to the hut",
 "Before Slaparska vas, a gravel pit shows moraine left behind by a glacier. In the village the route turns onto a forest road. Left at the junction is Turistična kmetija Rekar; for the hut, keep to the stream.",
 "From there it is 2.6 km of climbing to the hut. After your break, ride back down the same way to Tržič.",
 ),
 S(
 "Make it shorter",
 "Start in Grahovše instead of Tržič and the ride is a lot easier: 5 km and 300 m of climbing less.",
 "Check the hut’s opening times before you go, since that is where you will eat. Open K21 in Zyflow to keep the line and the hut on one map.",
 ),
 ],
 },
 "sl": {
 "lede": "Po Lomski dolini do doma pod Storžičem in po isti poti nazaj.",
 "intro": "K21 ima en cilj: Planinski dom pod Storžičem. Iz Tržiča se povzpneš do vasi Lom pod Storžičem, pelješ po široki zgornji dolini s Storžičem pred sabo in zadnji del opraviš po gozdni cesti ob potoku. Po postanku v domu se po isti poti spustiš nazaj.",
 "sections": [
 S(
 "Do Loma pod Storžičem",
 "Iz Tržiča se odpelji proti Lomu in na Slapu zavij desno. Prvi strmejši odsek te pripelje do vasi Lom pod Storžičem.",
 "Mimo cerkve sv. Katarine nadaljuj proti Grahovšam. Zgornja lomska dolina je širša in bolj uravnana, z razgledom na Belo peč, Javornik in Storžič.",
 ),
 S(
 "Zadnjih 2,6 km do doma",
 "Peskokop pred Slaparsko vasjo razkriva morensko gradivo, ki ga je tu odložil ledenik. V vasi zaviješ na gozdno cesto. Levo bi prišel do Turistične kmetije Rekar, za dom pa se drži potoka.",
 "Od tam te do doma loči še 2,6 km vzpona. Po okrepčilu se po isti poti vrneš v Tržič.",
 ),
 S(
 "Krajša različica",
 "Če začneš v Grahovšah namesto v Tržiču, je tura precej lažja: 5 km in 300 višinskih metrov manj.",
 "Pred odhodom preveri, kdaj je dom odprt, saj boš tam jedel. V Zyflowu imaš pot in dom na isti karti.",
 ),
 ],
 },
 },
 "k42-roznovenska": {
 "en": {
 "lede": "Forest paths and quiet villages just south of Tržič, on part of the Rožnovenska pot.",
 "intro": "K42 is a loop of villages and forest just south of Tržič. You climb through the forest to Hušica, ride through Brezje pri Tržiču, Leše and Peračica, then follow the signs of the Rožnovenska pot, a pilgrim path, across the Strašnik stream. Kovor and Loka bring you back to town. On a few short stretches you will push the bike.",
 "sections": [
 S(
 "Through the forest to Hušica",
 "Leave Tržič south-west towards Bistrica pri Tržiču and turn left towards Kovor. Before the bus stop in Loka, turn right off the main road onto a forest path and cross the stream.",
 "The climb to Hušica is only 500 metres long, but in places the surface is rough enough that you walk beside the bike. Want to skip it? Stay on the road through Kovor and Hudo instead.",
 ),
 S(
 "On the pilgrim path",
 "From Hušica the road takes you through Brezje pri Tržiču to Leše, where the asphalt turns into a good gravel road through Peračica. 900 metres past the village, turn sharp left onto the Rožnovenska pot. Straight on would take you to Brezje, where the pilgrim path starts and ends.",
 "Cross the Strašnik on the Zupanova brv footbridge and follow the signs towards Hudo, then go over a meadow down to the road between Kovor and Brdo. Through Zvirče and Kovor you come back to Loka and into Tržič.",
 ),
 S(
 "Good to know",
 "Forest paths, gravel and asphalt take turns on this loop.",
 "There are a lot of turns, especially in the forest, so open K42 in Zyflow before you start.",
 ),
 ],
 },
 "sl": {
 "lede": "Gozdne poti in mirne vasi tik južno od Tržiča, po delu Rožnovenske poti.",
 "intro": "K42 je krog po vaseh in gozdu tik južno od Tržiča. Skozi gozd se povzpneš na Hušico, pelješ skozi Brezje pri Tržiču, Leše in Peračico, nato pa slediš oznakam Rožnovenske poti čez potok Strašnik. Skozi Kovor in Loko se vrneš v mesto. Na nekaj kratkih odsekih boš kolo porinil.",
 "sections": [
 S(
 "Skozi gozd na Hušico",
 "Iz Tržiča se odpelji proti jugozahodu do Bistrice pri Tržiču in zavij levo proti Kovorju. Pred avtobusno postajo na Loki z glavne ceste zavij desno na gozdno pot in prečkaj potok.",
 "Vzpon na Hušico je dolg le 500 metrov, a je podlaga ponekod tako slaba, da boš šel peš ob kolesu. Ga želiš izpustiti? Nadaljuj po cesti skozi Kovor in Hudo.",
 ),
 S(
 "Po Rožnovenski poti",
 "S Hušice te cesta pelje skozi Brezje pri Tržiču do Leš, kjer asfalt preide v lep makadam skozi Peračico. 900 metrov za vasjo zavij ostro levo na Rožnovensko pot. Naravnost bi prišel na Brezje, kjer se romarska pot začne in konča.",
 "Čez Zupanovo brv prečkaj Strašnik in sledi oznakam proti Hudemu, nato se čez travnik spusti do ceste med Kovorjem in Brdom. Skozi Zvirče in Kovor se vrneš na Loko in v Tržič.",
 ),
 S(
 "Dobro je vedeti",
 "Na tem krogu se menjajo gozdne poti, makadam in asfalt.",
 "Zavojev je veliko, posebej v gozdu, zato K42 pred začetkom odpri v Zyflow.",
 ),
 ],
 },
 },
 "k43-dobrca": {
 "en": {
 "lede": "Along the Gorenjska balcony and up to the hut on Dobrča, with views in almost every direction.",
 "intro": "K43 takes you to one of the widest views around Tržič. You ride out through Bistrica pri Tržiču and climb to Brezje pri Tržiču, follow the road along the Gorenjska balcony, then turn onto the forest road up Dobrča. From the hut you come down past Lešanska planina and Bistriška planina, back to Brezje pri Tržiču and into town.",
 "sections": [
 S(
 "Along the Gorenjska balcony",
 "Head south out of Tržič onto a side road that runs below the main road to Ljubelj. Through a short tunnel and Bistrica pri Tržiču, turn right at the chapel, uphill towards Begunje, and climb to Brezje pri Tržiču.",
 "Where the climb ends, the road runs along the Gorenjska balcony, named for its views, through Hudi graben. About 200 metres past a sharp right bend with a chapel, the forest road to Dobrča turns off back to the right.",
 ),
 S(
 "Up to the hut on Dobrča",
 "Now comes the real climb: about 800 metres of height over a good 8 km. The upper part is rougher, but you can ride all of it.",
 "At the hut, look around before you sit down. To the east are Kriška gora, Storžič and the Kamnik and Savinja Alps, to the south-east the Ljubljana basin as far as Snežnik, and further round Jelovica, Pokljuka and the Julian Alps with Triglav. The hut is known for its kitchen.",
 ),
 S(
 "The way down",
 "The descent starts towards Lešanska planina and soon becomes a rough logging track. At Bistriška planina you can take the harder K43a descent to Ravne, or stay on the forest road down to Brezje pri Tržiču and turn left for town.",
 "The 26.9 km shown here is the main loop, without K43a. Open K43 in Zyflow to keep the line in view on the forest roads.",
 ),
 ],
 },
 "sl": {
 "lede": "Po gorenjskem balkonu in na kočo na Dobrči, z razgledom skoraj na vse strani.",
 "intro": "K43 te pripelje do enega najširših razgledov okoli Tržiča. Skozi Bistrico pri Tržiču se povzpneš na Brezje pri Tržiču, pelješ po gorenjskem balkonu in nato zaviješ na gozdno cesto proti Dobrči. Od koče se spustiš mimo Lešanske in Bistriške planine nazaj na Brezje pri Tržiču in v mesto.",
 "sections": [
 S(
 "Po gorenjskem balkonu",
 "Iz Tržiča se usmeri proti jugu na stransko cesto, ki teče pod glavno cesto proti Ljubelju. Skozi manjši predor in Bistrico pri Tržiču pripelješ do kapelice, kjer zaviješ desno v breg, proti Begunjam, in se povzpneš na Brezje pri Tržiču.",
 "Ko se vzpon konča, pelješ po gorenjskem balkonu, ki je ime dobil po razgledih, skozi Hudi graben. Kakih 200 metrov za ostrim desnim ovinkom s kapelico se desno nazaj odcepi gozdna cesta za Dobrčo.",
 ),
 S(
 "Na kočo na Dobrči",
 "Zdaj pride pravi vzpon: kakih 800 višinskih metrov na dobrih 8 km. Zgornji del ceste je malo slabši, a v celoti vozen.",
 "Pri koči se najprej ozri naokoli. Na vzhodu so Kriška gora, Storžič in Kamniško-Savinjske Alpe, na jugovzhodu Ljubljanska kotlina vse do Snežnika, naprej pa Jelovica, Pokljuka in Julijske Alpe s Triglavom. Koča slovi po dobri kuhinji.",
 ),
 S(
 "Spust",
 "Spust se začne proti Lešanski planini in kmalu preide v vlako. Na Bistriški planini lahko izbereš zahtevnejši spust na Ravne (K43a) ali pa se po gozdni cesti spustiš do Brezij pri Tržiču in na glavni cesti zaviješ levo v Tržič.",
 "Dolžina 26,9 km velja za osnovni krog brez K43a. V Zyflowu imaš pot pred sabo tudi na gozdnih cestah.",
 ),
 ],
 },
 },
 "k51-udin-borst": {
 "en": {
 "lede": "Around the foot of Udin boršt and across it, with Kriška gora and Storžič behind the trees.",
 "intro": "K51 circles the Udin boršt forest first and crosses it later. From Tržič you ride through the villages along its edge, Retnje, Duplje and Strahinj, with the forest on your left and the mountains behind it. Then gravel takes you across to Tenetiše, on past Letenice and Novake, and back over the forest to Sebenje and Križe.",
 "sections": [
 S(
 "Along the edge of the forest",
 "Leave Tržič south and climb gently to Pristava, then take the side road between the houses. At the end of the village it turns to gravel across the fields towards the school and the sports park.",
 "Through Retnje, Breg ob Bistrici and Zadraga, Udin boršt stays on your left, with Kriška gora, Tolsti vrh and Storžič rising behind it. In Zgornje Duplje, turn carefully off the main road towards Spodnje Duplje and Strahinj.",
 ),
 S(
 "Across Udin boršt",
 "In Strahinj turn left. The asphalt ends at the edge of the village, and after a short climb and descent you cross the forest towards Tenetiše.",
 "From Tenetiše the road leads through Letenice towards Novake, where one of the bells of the Pot treh zvonov stands. Turn right there towards the paragliding landing site, then left onto the forest road that takes you over Udin boršt to Sebenje. There is a fitness trail just before the village.",
 ),
 S(
 "Make it shorter",
 "For a shorter ride, start and finish in Križe, at the cemetery car park or by the school.",
 "Watch for the priority road at the junctions in Pristava. Open K51 in Zyflow so you don’t miss the turns through the villages.",
 ),
 ],
 },
 "sl": {
 "lede": "Okoli vznožja Udin boršta in čezenj, s Kriško goro in Storžičem nad drevesi.",
 "intro": "K51 gozd Udin boršt najprej obkroži, nato ga prečka. Iz Tržiča pelješ skozi vasi ob njegovem robu, Retnje, Duplje in Strahinj, z gozdom na levi in gorami za njim. Nato te makadam pelje čez gozd do Tenetiš, naprej mimo Letenic in Novak ter spet čez Udin boršt do Sebenj in Križ.",
 "sections": [
 S(
 "Ob robu gozda",
 "Iz Tržiča se odpelji proti jugu in rahlo navkreber do Pristave, nato zavij na stransko cesto med hišami. Na koncu naselja preide v makadam, ki te čez polje pripelje do šole in športnega parka.",
 "Skozi Retnje, Breg ob Bistrici in Zadrago imaš Udin boršt ves čas na levi, za njim pa se dvigajo Kriška gora, Tolsti vrh in Storžič. V Zgornjih Dupljah previdno zavij z glavne ceste proti Spodnjim Dupljam in Strahinju.",
 ),
 S(
 "Čez Udin boršt",
 "V Strahinju zavij levo. Na koncu vasi se asfalt konča in po kratkem vzponu in spustu prečkaš gozd proti Tenetišam.",
 "Iz Tenetiš te cesta pelje skozi Letenice proti Novakam, kjer stoji eden od zvonov Poti treh zvonov. Tam zavij desno proti pristajališču jadralnih padalcev in nato levo na gozdno cesto, ki te čez Udin boršt pripelje do Sebenj. Tik pred vasjo je trim poligon.",
 ),
 S(
 "Krajša različica",
 "Za krajšo vožnjo začni in končaj v Križah, na parkirišču pri pokopališču ali pri osnovni šoli.",
 "V Pristavi pazi na prednostno cesto. Pot odpri v Zyflow, da ti zavoji skozi vasi ne uidejo.",
 ),
 ],
 },
 },
 "k52-pot-treh-zvonov": {
 "en": {
 "lede": "An easy loop from Križe on the path of three bells.",
 "intro": "K52 is the shortest and easiest of the Tržič rides. From Križe you ride to Sebenje, climb briefly into the Udin boršt forest and follow the signs of the Pot treh zvonov, the path of three bells. On the way you pass all three bells, cross meadows with a view of Kriška gora and Storžič, and finish under the old linden tree in Žiganja vas.",
 "sections": [
 S(
 "Into Udin boršt",
 "From Križe take the side road to Sebenje. In the village centre turn left past the Pr’ Obstarju farm towards the Sebenje ski jumping centre, then onto a forest road up to the fitness trail.",
 "A short climb takes you up into Udin boršt. At the top, stay on the main forest road and follow the Pot treh zvonov signs.",
 ),
 S(
 "Three bells and a linden tree",
 "Out of the forest you cross a small bridge over the Parovnica stream into the meadows below Senično. This is the best view of the day, up to Kriška gora, Tolsti vrh and Storžič.",
 "Past the paragliding landing site you reach the second bell, on the road to Novake, and you can ring it. After a long but not steep climb comes the third, then Novine and the centre of Žiganja vas, with its century old linden and the little church of St Ulrich. From there it is a short ride through Sebenje back to Križe.",
 ),
 S(
 "Good for families",
 "At 10 km with 144 m of climbing, this is the route for children, a slow day or a first ride around Tržič.",
 "Open K52 in Zyflow to keep the bell route in view where the forest roads cross.",
 ),
 ],
 },
 "sl": {
 "lede": "Lahek krog iz Križ po Poti treh zvonov.",
 "intro": "K52 je najkrajša in najlažja med tržiškimi turami. Iz Križ se odpelješ v Sebenje, se na kratko povzpneš v gozd Udin boršt in slediš oznakam Poti treh zvonov. Na poti srečaš vse tri zvonove, prečkaš travnike z razgledom na Kriško goro in Storžič, krog pa skleneš pod staro lipo v Žiganji vasi.",
 "sections": [
 S(
 "V Udin boršt",
 "Iz Križ pelji po stranski cesti do Sebenj. V središču vasi zavij levo mimo kmetije Pr’ Obstarju proti Skakalnemu centru Sebenje in nato po gozdni cesti do trim poligona.",
 "Kratek vzpon te pripelje na Udin boršt. Na vrhu ostani na glavni gozdni cesti in sledi oznakam Poti treh zvonov.",
 ),
 S(
 "Trije zvonovi in lipa",
 "Ko prideš iz gozda, prečkaš mostič čez potok Parovnica in zapelješ med travnike pod Seničnim. Tu je najlepši razgled dneva, na Kriško goro, Tolsti vrh in Storžič.",
 "Mimo pristajališča jadralnih padalcev prideš do drugega zvona ob cesti proti Novakam, na katerega lahko pozvoniš. Po daljšem, a ne strmem klancu sledi tretji, nato Novine in središče Žiganje vasi s stoletno lipo in cerkvico sv. Urha. Od tam te kratka vožnja skozi Sebenje pripelje nazaj v Križe.",
 ),
 S(
 "Za družine",
 "Z 10 km in 144 m vzpona je to tura za otroke, počasen dan ali prvo vožnjo okoli Tržiča.",
 "Pot odpri v Zyflow, da ti oznake ne uidejo tam, kjer se gozdne ceste križajo.",
 ),
 ],
 },
 },
 "k53-kriva-jelka": {
 "en": {
 "lede": "Through the villages under Udin boršt to the famous Kriva jelka tree.",
 "intro": "K53 is a ride to one tree. From Tržič you follow the villages along the edge of Udin boršt to Strahinj, then turn into the forest and ride 3.4 km to Kriva jelka, the crooked fir. After the tree you go on to Žiganja vas and home through Sebenje, Križe and Pristava.",
 "sections": [
 S(
 "From Tržič to Strahinj",
 "The start is the same as K51: south out of Tržič to Pristava, on gravel across the fields and through Retnje and Breg ob Bistrici, with Udin boršt on your left.",
 "Through Zgornje and Spodnje Duplje you reach Strahinj, where the asphalt ends at the edge of the village. After a short climb and descent, turn left at the junction and ride 50 metres to a pond, a quiet place for a rest.",
 ),
 S(
 "To Kriva jelka",
 "Back on the road, ride on 300 metres towards Tenetiše and turn left into the forest. The road climbs gently for a while and brings you to Kriva jelka after 3.4 km.",
 "After the tree, ride on towards Duplje and turn right after 800 metres for Žiganja vas. Drop into the village and follow the village roads back through Sebenje, Križe and Pristava to Tržič.",
 ),
 S(
 "Make it shorter",
 "For a shorter ride, start and finish in Križe, at the cemetery car park or by the school.",
 "Want more forest? K51 and K55 cross the same woods. Open them side by side in Zyflow.",
 ),
 ],
 },
 "sl": {
 "lede": "Skozi vasi pod Udin borštom do znamenite Krive jelke.",
 "intro": "K53 je vožnja do enega drevesa. Iz Tržiča slediš vasem ob robu Udin boršta do Strahinja, nato zaviješ v gozd in po 3,4 km prideš do Krive jelke. Od drevesa nadaljuješ do Žiganje vasi in se skozi Sebenje, Križe in Pristavo vrneš domov.",
 "sections": [
 S(
 "Iz Tržiča do Strahinja",
 "Začetek je enak kot pri K51: iz Tržiča proti jugu do Pristave, po makadamu čez polje ter skozi Retnje in Breg ob Bistrici, z Udin borštom na levi.",
 "Skozi Zgornje in Spodnje Duplje prideš v Strahinj, kjer se na koncu vasi konča asfalt. Po kratkem vzponu in spustu v križišču zavij levo in po 50 metrih si pri ribniku, prijetnem kraju za počitek.",
 ),
 S(
 "Do Krive jelke",
 "Nazaj na cesti pelji še 300 metrov proti Tenetišam in zavij levo v gozd. Cesta se nekaj časa rahlo vzpenja in te po 3,4 km pripelje do Krive jelke.",
 "Po ogledu drevesa nadaljuj proti Dupljam in po 800 metrih zavij desno proti Žiganji vasi. Spusti se v vas in se po vaških cestah skozi Sebenje, Križe in Pristavo vrni v Tržič.",
 ),
 S(
 "Krajša različica",
 "Za krajšo vožnjo začni in končaj v Križah, na parkirišču pri pokopališču ali pri osnovni šoli.",
 "Si želiš več gozda? Tudi K51 in K55 vodita čez isti gozd. V Zyflow ju odpreš ob tej turi.",
 ),
 ],
 },
 },
 "k55-gozd-udin-borst": {
 "en": {
 "lede": "Up to Gozd under Kriška gora, then down through Udin boršt to Kriva jelka.",
 "intro": "K55 joins two kinds of riding. First you climb from Križe on gravel to Poljana and on to the hamlet of Gozd under Kriška gora. Then the route drops through meadow and forest towards Golnik, runs through Zalog and Goriče to Tenetiše and crosses Udin boršt past Kriva jelka, before Žiganja vas and the village roads bring you home.",
 "sections": [
 S(
 "Climbing to Gozd",
 "Leave Tržič south through Pristava to Križe. In the village turn left, following the markings, onto a road that turns to gravel at the end of the village and climbs towards Poljana and Zgornje Vetrno.",
 "There you join an asphalt road and follow it for a good 2 km to Gozd. The mountain shelter in Gozd is the place to eat before the descent.",
 ),
 S(
 "Down to Udin boršt",
 "Ride on through the hamlet and turn right after 100 metres onto a field path across a meadow, then find the logging track that drops into the forest. Above Golnik turn sharp left to Svarje, then descend through Zalog to Goriče.",
 "Follow the main road between Golnik and Kranj for 2.5 km, and past Tenetiše turn right towards Udin boršt. After 1.4 km of gravel turn right again for 3.4 km to Kriva jelka. From the tree you ride on to Žiganja vas and back through Sebenje, Križe and Pristava.",
 ),
 S(
 "Good to know",
 "The descent from Gozd follows a logging track that a hiking path joins lower down, so ride slowly and give way to walkers.",
 "For a shorter ride, start and finish in Križe. Open K55 in Zyflow so you don’t miss the turns on the way down from Gozd.",
 ),
 ],
 },
 "sl": {
 "lede": "Na Gozd pod Kriško goro, nato navzdol čez Udin boršt do Krive jelke.",
 "intro": "K55 združi dve vrsti vožnje. Najprej se iz Križ po makadamu povzpneš na Poljano in naprej do zaselka Gozd pod Kriško goro. Nato se čez travnik in gozd spustiš proti Golniku, pelješ skozi Zalog in Goriče do Tenetiš ter čez Udin boršt mimo Krive jelke, preden te Žiganja vas in vaške ceste pripeljejo domov.",
 "sections": [
 S(
 "Vzpon na Gozd",
 "Iz Tržiča se skozi Pristavo odpelji do Križ. V vasi zavij levo, po markacijah, na cesto, ki na koncu vasi preide v makadam in se vzpenja proti Poljani in Zgornjemu Vetrnemu.",
 "Tam se priključiš asfaltni cesti in ji slediš še dobra 2 km do Gozda. V Planinskem zavetišču v Gozdu se okrepčaj pred spustom.",
 ),
 S(
 "Navzdol do Udin boršta",
 "Skozi zaselek pelji naprej, po 100 metrih zavij desno na poljsko pot čez travnik in poišči vlako, ki se spušča v gozd. Nad Golnikom zavij ostro levo na pot, ki te pripelje v Svarje, nato pa se skozi Zalog spusti do Gorič.",
 "Po glavni cesti med Golnikom in Kranjem pelješ 2,5 km, za vasjo Tenetiše pa zaviješ desno proti Udin borštu. Po 1,4 km makadama znova zavij desno in po 3,4 km si pri Krivi jelki. Od drevesa nadaljuješ do Žiganje vasi in se skozi Sebenje, Križe in Pristavo vrneš v Tržič.",
 ),
 S(
 "Dobro je vedeti",
 "Spust z Gozda poteka po vlaki, ki se ji niže priključi planinska pot, zato pelji počasi in pohodnikom pusti prednost.",
 "Za krajšo vožnjo začni in končaj v Križah. Z Zyflowom ti zavoji na spustu z Gozda ne uidejo.",
 ),
 ],
 },
 },
 "mali-vrh": {
 "en": {
 "lede": "An easy forest road to the lookout under Mali vrh, with Storžič and Košuta in view.",
 "intro": "This is the gentle ride of the Jezersko set. From the TIC in Zgornje Jezersko you head towards Makekova Kočna, climb an easy forest road to the lookout under Mali vrh and carry on to a bench at the end of the road above the Kokra. Then you ride back the way you came. Allow a little over three hours.",
 "sections": [
 S(
 "To the lookout under Mali vrh",
 "Get your bearings at the panorama board by the TIC, then take the asphalt towards Makekova Kočna until the fork for the farm. Keep straight on onto the forest road, which climbs gently.",
 "After about four kilometres, on a sharp left bend, you reach the lookout under Mali vrh. The view takes in Virnikov Grintovec, Komatevra, Stegovnik, Storžič and the Košuta ridge.",
 ),
 S(
 "End of the road and back",
 "The same easy grade takes you to the end of the road, where a bench looks out over the Kokra and Jezerska Kočna.",
 "Ride back the same way. You share the road with hikers, so keep your speed down on the shaded descent.",
 ),
 S(
 "Good to know",
 "It fits into half a day, with time for a café in the valley afterwards.",
 "Staying longer in Jezersko? Ravenska Kočna and Jezerski vrh start from the same valley. Open them in Zyflow.",
 ),
 ],
 },
 "sl": {
 "lede": "Lahka gozdna cesta do razgledišča pod Malim vrhom, s Storžičem in Košuto pred sabo.",
 "intro": "To je najmirnejša med jezerskimi turami. Od TIC na Zgornjem Jezerskem kreneš proti Makekovi Kočni, se po blagi gozdni cesti povzpneš do razgledišča pod Malim vrhom in nadaljuješ do klopce na koncu ceste nad Kokro. Nazaj se vrneš po isti poti. Računaj na dobre tri ure.",
 "sections": [
 S(
 "Do razgledišča pod Malim vrhom",
 "Pri panoramski tabli ob TIC se orientiraj, nato pelji po asfaltu proti Makekovi Kočni do odcepa za kmetijo. Nadaljuj naravnost na gozdno cesto, ki se blago vzpenja.",
 "Po približno štirih kilometrih, na ostrem levem ovinku, prideš do razgledišča pod Malim vrhom. Pred sabo imaš Virnikov Grintovec, Komatevro, Stegovnik, Storžič in greben Košute.",
 ),
 S(
 "Konec ceste in nazaj",
 "Po enako blagem klancu pelješ do konca ceste, kjer s klopce gledaš na Kokro in Jezersko Kočno.",
 "Nazaj se vrni po isti poti. Cesto si deliš s pohodniki, zato na senčnem spustu pelji počasi.",
 ),
 S(
 "Dobro je vedeti",
 "Tura je za pol dneva, s časom za kavo v dolini.",
 "Ostajaš dlje? Ravenska Kočna in Jezerski vrh se začneta v isti dolini. Odpri ju v Zyflow.",
 ),
 ],
 },
 },
 "ravenska-kocna": {
 "en": {
 "lede": "Past Planšarsko jezero into Ravenska Kočna and up to the pasture at Štularjeva planina.",
 "intro": "This ride goes deep into the valley. From the TIC you pass Planšarsko jezero, ride into Ravenska Kočna with the mountain walls ahead, and finish with a climb to Štularjeva planina, facing Skuta. You come back the same way, in about two and a quarter hours.",
 "sections": [
 S(
 "Into Ravenska Kočna",
 "From the TIC ride to Planšarsko jezero and keep it on your right. At the Pod Turni hunting lodge, the barrier lets cyclists through into Ravenska Kočna.",
 "Past the Ancel farm the asphalt turns to gravel. Ride on past the rest area of the theme trail and the car park to the lower station of the cableway that supplies Češka koča.",
 ),
 S(
 "Up to Štularjeva planina",
 "Turn right here for the last two kilometres of climbing. On the pasture, take your time with the view of Skuta and the peaks around it as far as Goli vrh.",
 "Ride back down the same way. Hikers use this valley too, so slow down when you meet them, and stop at the lake again on your way home.",
 ),
 S(
 "Good to know",
 "At a steady pace it leaves time for a second short ride on the same day.",
 "Mali vrh starts from the same TIC. Open both in Zyflow to plan a day in Jezersko.",
 ),
 ],
 },
 "sl": {
 "lede": "Mimo Planšarskega jezera v Ravensko Kočno in na Štularjevo planino.",
 "intro": "Ta tura gre globoko v dolino. Od TIC pelješ mimo Planšarskega jezera, zapelješ v Ravensko Kočno s stenami pred sabo in se na koncu povzpneš na Štularjevo planino, nasproti Skute. Nazaj se vrneš po isti poti, vse skupaj v dobrih dveh urah.",
 "sections": [
 S(
 "V Ravensko Kočno",
 "Od TIC se odpelji do Planšarskega jezera in ga obvozi po desni. Pri lovski koči Pod Turni zapornica kolesarje spusti naprej v Ravensko Kočno.",
 "Za kmetijo Ancel asfalt preide v makadam. Pelji mimo počivališča tematske poti in parkirišča do spodnje postaje tovorne žičnice za Češko kočo.",
 ),
 S(
 "Na Štularjevo planino",
 "Tu zavij desno za zadnja dva kilometra vzpona. Na planini si vzemi čas za pogled na Skuto in vrhove okoli nje vse do Golega vrha.",
 "Nazaj se spusti po isti poti. Po dolini hodijo tudi pohodniki, zato ob srečanju upočasni, na poti domov pa se še enkrat ustavi ob jezeru.",
 ),
 S(
 "Dobro je vedeti",
 "V enakomernem tempu ti ostane čas še za eno kratko vožnjo isti dan.",
 "Mali vrh se začne pri istem TIC. Odpri obe turi v Zyflow in si načrtuj dan na Jezerskem.",
 ),
 ],
 },
 },
 "jezerski-vrh": {
 "en": {
 "lede": "From the mineral spring to the old border crossing, then on to Ankova planina for the view.",
 "intro": "This ride climbs out of Jezersko to the saddle at Jezerski vrh, where the border crossing used to be, and on to the pasture at Ankova planina. From there you see Ravenska Kočna and the Kamnik and Savinja Alps. The way home passes St Andrew’s church, Šenkova domačija and Planšarsko jezero. Allow about two and a half hours.",
 "sections": [
 S(
 "Up to Jezerski vrh",
 "You start in Zgornje Jezersko and pass Jezerska slatina, the mineral spring, early on. The road up to the border is one you share with road cyclists.",
 "At the former border crossing, turn left between the Slovenian and Austrian buildings for a short, steeper climb.",
 ),
 S(
 "Ankova planina and home",
 "As the climb eases the views open: Ravenska Kočna, the wall of the Kamnik and Savinja Alps, and the whole Jezersko valley with Veliki vrh, Kozji vrh and Storžič. An easier road takes you on to Ankova planina and the old military post.",
 "On the way back down you pass St Andrew’s church, Šenkova domačija and Planšarsko jezero before the loop ends in Zgornje Jezersko.",
 ),
 S(
 "Good to know",
 "The saddle is open to the weather, so pack a layer for the top and the descent.",
 "On a weekend in Jezersko, pair it with Mali vrh or Ravenska Kočna. You can open all three in Zyflow.",
 ),
 ],
 },
 "sl": {
 "lede": "Od Jezerske slatine do nekdanjega mejnega prehoda in naprej na Ankovo planino.",
 "intro": "Ta tura se z Jezerskega povzpne na sedlo Jezerski vrh, kjer je bil nekoč mejni prehod, in naprej do Ankove planine. Od tam vidiš Ravensko Kočno in Kamniško-Savinjske Alpe. Na poti domov so cerkev sv. Andreja, Šenkova domačija in Planšarsko jezero. Računaj na približno dve uri in pol.",
 "sections": [
 S(
 "Na Jezerski vrh",
 "Začneš na Zgornjem Jezerskem in kmalu pelješ mimo Jezerske slatine. Cesto do meje si deliš s cestnimi kolesarji.",
 "Na nekdanjem mejnem prehodu zavij levo med slovensko in avstrijsko stavbo, kjer te čaka kratek, bolj strm vzpon.",
 ),
 S(
 "Ankova planina in pot domov",
 "Ko se vzpon unese, se odprejo razgledi: Ravenska Kočna, stena Kamniško-Savinjskih Alp in vsa jezerska dolina z Velikim vrhom, Kozjim vrhom in Storžičem. Po lažji cesti nadaljuješ do Ankove planine in stare vojaške postojanke.",
 "Navzdol pelješ mimo cerkve sv. Andreja, Šenkove domačije in Planšarskega jezera, nato pa krog skleneš na Zgornjem Jezerskem.",
 ),
 S(
 "Dobro je vedeti",
 "Sedlo je izpostavljeno vremenu, zato za vrh in spust vzemi dodatno plast.",
 "Za vikend na Jezerskem jo združi z Malim vrhom ali Ravensko Kočno. Vse tri odpreš v Zyflow.",
 ),
 ],
 },
 },
 "spodnji-virnik": {
 "en": {
 "lede": "A short loop to a spring that is still making rock, and an organic farm.",
 "intro": "The shortest Jezersko ride is also the most curious. From Zgornje Jezersko you drop to Spodnji Kraj, follow the upper Kokra to the old tufa quarry, where a spring is still laying down new rock, and climb to the Spodnji Virnik organic farm. One steep pitch can be walked. The whole loop takes about an hour and a half.",
 "sections": [
 S(
 "To the tufa quarry",
 "From Zgornje Jezersko ride down to Spodnji Kraj and turn towards the upper Kokra. Virnikov Grintovec comes into view on your right as you ride along the valley floor.",
 "Past the first rise you reach the tufa and the spring, where calcium carbonate is still turning into rock. This is what you came for.",
 ),
 S(
 "Spodnji Virnik farm",
 "After the stream crossing, a short steep climb leads up to Spodnji Virnik. Leave the bike for a few minutes’ walk to the spring, then see if the farm has cheese, yoghurt or skuta on offer.",
 "From the farm a gravel road takes you down to the main road and an easy ride back to the start.",
 ),
 S(
 "Good to know",
 "Bring a small backpack if you want to take something home from the farm.",
 "On a longer stay, this is the short ride for an evening or a rest day. Open the bigger Jezersko rides beside it in Zyflow.",
 ),
 ],
 },
 "sl": {
 "lede": "Kratek krog do izvira, ki še vedno ustvarja kamen, in do ekološke kmetije.",
 "intro": "Najkrajša jezerska tura je tudi najbolj nenavadna. Z Zgornjega Jezerskega se spustiš v Spodnji Kraj, ob zgornji Kokri pripelješ do starega kamnoloma lehnjaka, kjer izvir še vedno odlaga nov kamen, in se povzpneš do ekološke kmetije Spodnji Virnik. En strm klanec lahko prehodiš. Ves krog traja približno uro in pol.",
 "sections": [
 S(
 "Do kamnoloma lehnjaka",
 "Z Zgornjega Jezerskega se spusti v Spodnji Kraj in zavij proti zgornji Kokri. Ko pelješ po dnu doline, se na desni pokaže Virnikov Grintovec.",
 "Za prvim vzponom prideš do lehnjaka in izvira, kjer se kalcijev karbonat še vedno spreminja v kamen. Zaradi tega si tu.",
 ),
 S(
 "Kmetija Spodnji Virnik",
 "Za prečkanjem potoka te kratek strm vzpon pripelje do Spodnjega Virnika. Kolo pusti za nekaj minut hoje do izvira, nato pa na kmetiji poglej, ali imajo sir, jogurt ali skuto.",
 "S kmetije te makadam pripelje do glavne ceste in lahke vožnje nazaj na začetek.",
 ),
 S(
 "Dobro je vedeti",
 "Če želiš kaj odnesti s kmetije, vzemi s sabo majhen nahrbtnik.",
 "Ob daljšem bivanju je to kratka tura za večer ali dan počitka. Daljše jezerske ture odpreš ob njej v Zyflow.",
 ),
 ],
 },
 },
}


def apply_lang(data: dict, lang: str) -> None:
 for slug, pack in COPY.items():
 if slug not in data["routes"]:
 raise SystemExit(f"missing route {slug}")
 block = pack[lang]
 route = data["routes"][slug]
 route["lede"] = block["lede"]
 route["intro"] = block["intro"]
 route["sections"] = block["sections"]
 # Drop legacy flat keys so parity stays clean
 for k in (
 "section1Title",
 "section1Body",
 "section2Title",
 "section2Body",
 ):
 route.pop(k, None)
 data["routes"][slug] = route


def main() -> None:
 missing = []
 for path, lang in ((EN, "en"), (SL, "sl")):
 data = json.loads(path.read_text())
 apply_lang(data, lang)
 for slug in data["routes"]:
 if slug not in COPY:
 missing.append(slug)
 path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
 # stats
 chars = sum(
 len(data["routes"][s]["intro"])
 + sum(
 len(sec["body"]) + len(sec.get("body2", ""))
 for sec in data["routes"][s]["sections"]
 )
 for s in data["routes"]
 )
 print(f"{path.name}: avg body chars ~{chars // len(data['routes'])}")
 if missing:
 raise SystemExit(f"no expanded copy for {sorted(set(missing))}")

 # parity
 en = json.loads(EN.read_text())
 sl = json.loads(SL.read_text())

 def keys(obj, prefix=""):
 out = set()
 if isinstance(obj, dict):
 for k, v in obj.items():
 p = f"{prefix}.{k}" if prefix else k
 out.add(p)
 out |= keys(v, p)
 elif isinstance(obj, list):
 for i, v in enumerate(obj):
 p = f"{prefix}[{i}]"
 out.add(p)
 out |= keys(v, p)
 return out

 diff = keys(en) ^ keys(sl)
 if diff:
 raise SystemExit(f"parity broken: {sorted(list(diff))[:20]}")
 print("parity ok, routes", len(COPY))


if __name__ == "__main__":
 main()
