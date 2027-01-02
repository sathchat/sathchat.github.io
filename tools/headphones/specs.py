"""Specs and shape codes for each pair. Battery is hours with noise cancelling on where a pair has it.
Shape and cushion codes run 1 (least) to 5 (most). `est` lists the codes no review settled, so they are judgement calls."""
# id: name, brand, short, list $, lowest $ seen on a review page, battery rated, battery tested, tested by, battery ANC off, weight g,
COLS = 'name short list low rated tested off weight water aux auxnote'.split()
SPECS = {
 'major4':  ['Marshall Major IV','Major IV',150,69,80,None,None,165,None,'jack','3.5 mm socket, cable in the box'],
 'major5':  ['Marshall Major V','Major V',170,108,100,92.9,None,186,None,'jack','3.5 mm socket, coiled cable in the box'],
 'milton':  ['Marshall Milton ANC','Milton',229,229,50,None,80,200,None,'usbc','USB-C to 3.5 mm cable in the box; needs battery'],
 'monitor3':['Marshall Monitor III ANC','Monitor III',350,200,70,None,100,250,None,'usbc','USB-C to 3.5 mm cable in the box'],
 'xm6':     ['Sony WH-1000XM6','XM6',449,398,30,None,None,254,None,'jack','3.5 mm socket, cable in the box'],
 'ch730n':  ['Sony WH-CH730N','CH730N',180,98,50,None,75,207,None,'jack','3.5 mm socket, standard cable'],
 'm5':      ['Sennheiser Momentum 5','Momentum 5',400,350,57,None,None,290,None,'jack','Analog socket, cable in the box'],
 'qcu2':    ['Bose QuietComfort Ultra (2nd Gen)','QC Ultra 2',449,360,30,27.2,45,250,None,'jack','2.5 mm socket with a 3.5 mm cable; needs battery'],
 'n1':      ['Nothing Headphone (1)','Nothing (1)',299,252,35,42.9,80,329,'IP52','jack','3.5 mm socket, cable in the box; must be switched on'],
 'na':      ['Nothing Headphone (a)','Nothing (a)',199,199,75,None,135,310,'IP52','jack','3.5 mm socket, cable in the box'],
 'cmf':     ['CMF Headphone Pro','CMF Pro',99,79,50,43.2,100,283,'IPX2','jack','3.5 mm socket, cable in the box'],
 'ace':     ['Sonos Ace','Sonos Ace',449,449,30,32.2,None,312,None,'usbc','USB-C to 3.5 mm cable in the box'],
 'px7s3':   ['Bowers & Wilkins Px7 S3','Px7 S3',449,407,30,None,None,300,None,'usbc','USB-C to 3.5 mm cable in the box'],
 'space2':  ['Soundcore Space 2','Space 2',130,100,50,53.4,70,264,None,'jack','3.5 mm socket, cable in the box'],
 'tourone': ['JBL Tour One M3','Tour One M3',450,150,40,55.6,70,278,None,'usbc','USB-C to 3.5 mm cable in the box'],
 'm50':     ['Audio-Technica ATH-M50xBT2','M50xBT2',219,179,50,64.9,None,311,None,'jack','Audio cable in the box'],
 'w830nb':  ['Edifier W830NB','W830NB',80,64,54,None,94,267,None,'none','USB-C digital audio only, no analog socket'],
 'bathys':  ['Focal Bathys','Bathys',699,599,30,31.5,None,350,None,'jack','3.5 mm socket, cable in the box; needs battery'],
 'apm2':    ['Apple AirPods Max 2','AirPods Max 2',549,449,20,21.5,None,386,None,'extra','USB-C to 3.5 mm cable sold separately'],
}
# Shape: fit, outline (round/oval/square/tall), round 0-1, arm, band, fold, bulk, metal. Cushion: plush, depth, airy, clamp, bandpad.
SCOLS = 'fit outline round arm band fold bulk metal plush depth airy clamp bandpad est'.split()
SHAPE = {
 'major4':  ['on','square',.25,'wire','arch','ball',2,2, 3,1,3,2.5,2, 'bulk airy'],
 'major5':  ['on','square',.25,'wire','arch','ball',2,2, 4,1,3,3,2.5, 'bulk airy'],
 'milton':  ['on','square',.3,'wire','arch','ball',2,2.5, 4.5,1.5,3,2,3.5, 'bulk airy depth'],
 'monitor3':['over','oval',.65,'wire','arch','ball',3,3, 4,2.5,2.5,3,4, 'bulk depth clamp'],
 'xm6':     ['over','oval',.75,'arm','arch','ball',3.5,1.5, 4,2.5,3.5,3.5,3, 'metal'],
 'ch730n':  ['over','oval',.75,'arm','arch','ball',3,1.5, 4,2,3,2,3, 'bulk airy bandpad'],
 'm5':      ['over','oval',.8,'yoke','arch','flat',3,2, 3.5,3.5,2.5,3,4, 'bulk plush depth bandpad'],
 'qcu2':    ['over','oval',.8,'yoke','arch','ball',3,3, 4,2.5,3,2.5,4, 'bulk'],
 'n1':      ['over','tall',.3,'stem','arch','flat',4,4, 4,3.5,2,4,3.5, 'depth'],
 'na':      ['over','tall',.35,'stem','arch','flat',4,1, 3.5,4.5,2,4,3, 'bulk plush bandpad'],
 'cmf':     ['over','round',1,'stem','arch','flat',3.5,1, 4,3.5,3,3,2.5, 'bulk depth airy'],
 'ace':     ['over','oval',.75,'stem','arch','flat',2.5,3.5, 4.5,2,3,3.5,4.5, 'bulk airy'],
 'px7s3':   ['over','oval',.7,'yoke','arch','flat',2.5,4, 3.5,3,2.5,3,3.5, 'metal depth bandpad'],
 'space2':  ['over','round',.9,'arm','arch','ball',3.5,2, 4.5,4.5,2,4,4, 'bulk'],
 'tourone': ['over','oval',.75,'arm','arch','ball',3,1, 4.5,4,2,3,3, 'bulk'],
 'm50':     ['over','round',.9,'yoke','arch','ball',4,2, 3.5,3,1.5,4.5,3, 'bulk depth'],
 'w830nb':  ['over','oval',.8,'arm','arch','ball',3,1, 4,3,3,3.5,3, 'bulk depth airy'],
 'bathys':  ['over','oval',.85,'yoke','arch','flat',4.5,4.5, 4.5,5,2,4,4.5, 'bulk'],
 'apm2':    ['over','tall',.45,'stem','mesh','flat',4,5, 4,5,4.5,3,2, 'bulk'],
}
# Toughness evidence found in the reviews and support pages. pads/battery: 1 = swappable yourself, .5 = repair service or hard to source, 0 = nothing found.
# hinge: 2 = cups never fold inward (no folding hinge to snap), 1 = folds but reviewers praise the hinge or it is metal, 0 = folds, nothing in its favour.
REPAIR = {
 'major4':[1,0,0],'major5':[0,.5,0],'milton':[1,1,0],'monitor3':[1,0,1],'xm6':[1,0,1],'ch730n':[1,0,1],'m5':[1,1,2],'qcu2':[.5,0,1],
 'n1':[0,0,2],'na':[0,0,2],'cmf':[1,0,2],'ace':[1,0,2],'px7s3':[.5,0,2],'space2':[0,0,0],'tourone':[0,0,0],'m50':[0,0,0],'w830nb':[0,0,0],'bathys':[0,0,2],'apm2':[1,0,2],
}
