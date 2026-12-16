const assert = require("assert").strict;
const fare = require("./fare.js");

const mvd = fare.taxiFare({ meters: 100, zone: "montevideo" });
assert.equal(mvd.fichas, 0);
assert.equal(mvd.total, 70.95);

const oneBlock = fare.taxiFare({ meters: 200, zone: "montevideo" });
assert.equal(oneBlock.fichas, 1);
assert.equal(oneBlock.total, fare.cents(70.95 + 4.13));

const midBlock = fare.taxiFare({ meters: 150, zone: "montevideo" });
assert.equal(midBlock.fichas, 1);

const fiveKm = fare.taxiFare({ meters: 5000, zone: "montevideo" });
assert.equal(fiveKm.fichas, 49);
assert.equal(fiveKm.total, fare.cents(70.95 + 49 * 4.13));

const night = fare.taxiFare({ meters: 5000, zone: "montevideo", surcharge: true });
assert.equal(night.total, fare.cents(fiveKm.total * 1.2));

const wait = fare.taxiFare({ meters: 100, zone: "montevideo", waitMin: 60 });
assert.equal(wait.waitFare, 632.97);
assert.equal(wait.total, fare.cents(70.95 + 632.97));

const bags = fare.taxiFare({ meters: 100, zone: "montevideo", extraBags: 2 });
assert.equal(bags.bagFare, fare.cents(29.04 * 2));

const maldonado = fare.taxiFare({ meters: 1000, zone: "maldonado" });
assert.equal(maldonado.fichas, Math.ceil((1000 - 700) / 140));
assert.equal(maldonado.total, fare.cents(90.45 + 3 * 13));

const rate = { base: 75, perKm: 28, perMin: 5.5, minimum: 180 };
const detail = fare.appFareDetail(rate, 4.4, 15, 1);
assert.equal(detail.total, fare.cents(75 + detail.kmCost + detail.minCost));
assert.equal(detail.appliedMinimum, false);

const shortTrip = fare.appFareDetail(rate, 0.4, 2, 1);
assert.equal(shortTrip.appliedMinimum, true);
assert.equal(shortTrip.total, 180);

const surged = fare.appFareDetail(rate, 4.4, 15, 1.4);
assert.equal(surged.total, fare.cents(detail.beforeDemand * 1.4));

assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "middle", slider: 50 }), 500);
assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "uber", slider: 50 }), 400);
assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "cabify", slider: 50 }), 600);
assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "slider", slider: 25 }), 450);
assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "undercut", slider: 50 }), 360);
assert.equal(fare.aimPrice({ uber: 400, cabify: 600, mode: "custom", slider: 50, custom: 510 }), 510);
assert.equal(fare.aimPrice({ uber: null, cabify: 600, mode: "middle", slider: 50 }), 600);
assert.equal(fare.aimPrice({ uber: null, cabify: null, mode: "middle", slider: 50 }), null);

assert.equal(fare.roundMoney(545, 10), 550);
assert.equal(fare.roundMoney(545, 50), 550);
assert.equal(fare.roundMoney(520, 50), 500);
assert.equal(fare.roundMoney(545, 1), 545);

assert.equal(fare.parseMoney("1.250"), 1250);
assert.equal(fare.parseMoney("$ 1.250"), 1250);
assert.equal(fare.parseMoney("1.250,50"), 1250.5);
assert.equal(fare.parseMoney("1250.50"), 1250.5);
assert.equal(fare.parseMoney("1,5"), 1.5);
assert.equal(fare.parseMoney(""), null);
assert.equal(fare.parseMoney("860 pesos"), 860);

const cal = fare.calibratePerKm(rate, 10, 20, 75 + 28 * 10 + 5.5 * 20, 1);
assert.equal(cal.ok, true);
assert.equal(cal.perKm, 28);

const bad = fare.calibratePerKm({ base: 500, perKm: 10, perMin: 0, minimum: 0 }, 2, 0, 100, 1);
assert.equal(bad.ok, false);

console.log("tarifas ok");
