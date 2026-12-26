// Kessho / 01. Original polygon lettering; no font or downloaded model.
// Units mm. Emit two aligned volumes, never two independently centred objects.
part = 0;
edge = false;

module tile() {
    linear_extrude(2.4)
        polygon([[-20,-8],[20,-8],[22,-6],[22,6],[20,8],[-20,8],[-22,6],[-22,-6]]);
}

// Letter box 5 x 8, stems 1.25 mm. The second S reuses the same outline.
module glyph(letter) {
    if (letter == "K")
        polygon([[0,0],[1.25,0],[1.25,3.1],[3.6,0],[5.2,0],[2.1,4.1],
                 [5.1,8],[3.5,8],[1.25,5.05],[1.25,8],[0,8]]);
    if (letter == "E")
        polygon([[0,0],[5,0],[5,1.25],[1.25,1.25],[1.25,3.4],[4.5,3.4],
                 [4.5,4.6],[1.25,4.6],[1.25,6.75],[5,6.75],[5,8],[0,8]]);
    if (letter == "S")
        polygon([[0,0],[4.1,0],[5,0.9],[5,3.75],[4.15,4.6],[1.25,4.6],
                 [1.25,6.75],[5,6.75],[5,8],[0.9,8],[0,7.1],[0,4.25],
                 [0.85,3.4],[3.75,3.4],[3.75,1.25],[0,1.25]]);
    if (letter == "H")
        polygon([[0,0],[1.25,0],[1.25,3.4],[3.75,3.4],[3.75,0],[5,0],
                 [5,8],[3.75,8],[3.75,4.6],[1.25,4.6],[1.25,8],[0,8]]);
    if (letter == "O")
        difference() {
            polygon([[0.9,0],[4.1,0],[5,0.9],[5,7.1],[4.1,8],[0.9,8],[0,7.1],[0,0.9]]);
            translate([1.25,1.25]) square([2.5,5.5]);
        }
}

module lettering() {
    translate([0,0,2.4]) linear_extrude(0.8)
        for (i=[0:5]) translate([i*6.4-18.5,-4]) glyph("KESSHO"[i]);
}

// B: (x,y,z) -> (x,-z,y+8). Positive X rotation seats the long edge.
translate(edge ? [0,0,8] : [0,0,0])
    rotate([edge ? 90 : 0,0,0])
        if (part == 0) tile(); else lettering();
