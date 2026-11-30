import { Component, OnInit, AfterViewInit, Output, EventEmitter, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { FormGroup, FormBuilder } from '@angular/forms';

import { ToastrService } from 'ngx-toastr';
import * as L from 'leaflet';
import 'Leaflet.Deflate';
import { filter } from 'rxjs/operators';

import { MapService } from '@geonature_common/map/map.service';
import { MapListService } from '@geonature_common/map-list/map-list.service';
import { ConfigService } from '@geonature/services/config.service';

import { Page } from '../shared/page';
import { DataService } from '../services/data.service';
import { StoreService } from '../services/store.service';
import { UserService } from '../services/user.service';

@Component({
  selector: 'site-map-list',
  templateUrl: 'site-map-list.component.html',
  styleUrls: ['site-map-list.component.scss']
})
export class SiteMapListComponent implements OnInit, AfterViewInit, OnDestroy {
  public sites: any;
  public filteredData: any[] = [];
  public tabOrganism: { id: any, label: any }[] = [];
  public tabCom: { id: any, label: any }[] = [];
  public tabHab: { id: any, label: any }[] = [];
  public tabYears: any[] = [];
  public loadingIndicator = true;
  public center: any;
  public zoom: any;
  private map: any;
  public filterForm?: FormGroup;
  public oldFilterDate: any;
  public page = new Page();
  public isAllowed = false;
  private deflateFeatures: any;

  @Output()
  onDeleteFiltre = new EventEmitter<any>();

  constructor(
    public config: ConfigService,
    public mapService: MapService,
    private api: DataService,
    public storeService: StoreService,
    public mapListService: MapListService,
    public router: Router,
    private toastr: ToastrService,
    private formBuilder: FormBuilder,
    private userService: UserService
  ) { }

  ngOnInit() {
    this.center = this.storeService.shtConfig.zoom_center;
    this.zoom = this.storeService.shtConfig.zoom;

    this.loadInitialData();
    this.checkPermission();
    this.initializeFilterForm();
    this.initializeFilterControls();
  }

  private loadInitialData() {
    this.storeService.loadQueryString();
    this.onChargeList(this.storeService.queryString);
  }

  private initializeFilterForm() {
    this.filterForm = this.formBuilder.group({
      filterYear: this.getInitialFilterValue('year'),
      filterOrga: this.getInitialFilterValue('organisme'),
      filterCom: this.getInitialFilterValue('commune'),
      filterHab: this.getInitialFilterValue('cd_hab')
    });
  }

  private getInitialFilterValue(filterName: string) {
    let value;
    if (this.storeService.queryString.has(filterName)) {
      value = this.storeService.queryString.get(filterName);
    }
    return value;
  }

  private initializeFilterControls() {
    if (!this.filterForm) return;
    this.filterForm.controls.filterYear.valueChanges.pipe(
      filter(input => {
        return input != null && input.toString().length === 4;
      })
    )
      .subscribe(year => {
        this.onSearchDate(year);
      });

    this.filterForm.controls.filterYear.valueChanges.pipe(
      filter(input => {
        return input === null;
      })
    )
      .subscribe(() => {
        this.onDeleteParams('year');
        this.onDeleteFiltre.emit();
      });

    this.filterForm.controls.filterOrga.valueChanges.pipe(
      filter(select => {
        return select !== null;
      })
    )
      .subscribe(org => {
        this.onSearchOrganisme(org);
      });

    this.filterForm.controls.filterOrga.valueChanges.pipe(
      filter(input => {
        return input === null;
      })
    )
      .subscribe(() => {
        this.onDeleteParams('organisme');
        this.onDeleteFiltre.emit();
      });

    this.filterForm.controls.filterCom.valueChanges.pipe(
      filter(select => {
        return select !== null;
      })
    )
      .subscribe(com => {
        this.onSearchCom(com);
      });

    this.filterForm.controls.filterCom.valueChanges.pipe(
      filter(input => {
        return input === null;
      })
    )
      .subscribe(() => {
        this.onDeleteParams('commune');
        this.onDeleteFiltre.emit();
      });

    this.filterForm.controls.filterHab.valueChanges.pipe(
      filter(select => {
        return select !== null;
      })
    )
      .subscribe(hab => {
        this.onSearchHab(hab);
      });

    this.filterForm.controls.filterHab.valueChanges.pipe(
      filter(input => {
        return input === null;
      })
    )
      .subscribe(() => {
        this.onDeleteParams('cd_hab');
        this.onDeleteFiltre.emit();
      });
  }

  ngOnDestroy() {
    this.storeService.saveQueryString();
    this.storeService.clearQueryString();
  }

  ngAfterViewInit() {
    this.map = this.mapService.getMap();
    this.addDeflateFeature();
    this.addCustomControl();
    this.addLegend();

    this.api
      .getOrganisme()
      .subscribe(organisms => {
        if (!organisms || !Array.isArray(organisms) || organisms.length === 0) return

        const existing = this.tabOrganism ?? [];
        const seenLabels = new Set<string>();
        const newItems = organisms
          .filter((org) => {
            const label = org.nom_organisme ?? '';
            if (seenLabels.has(label)) return false;
            seenLabels.add(label);
            return true;
          })
          .map((org: { id_organisme: string, nom_organisme: string }): { label: string, id: any } => ({ label: org.nom_organisme, id: org.id_organisme }))

        this.tabOrganism = [...existing, ...newItems].sort((a, b) =>
          (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' })
        );
      });

    this.api
      .getCommune(this.config['SHT']['MODULE_CODE'], {
        id_area_type: this.storeService.shtConfig.id_type_commune
      })
      .subscribe((info: any) => {
        if (!info || !Array.isArray(info) || info.length === 0) return

        const existing = this.tabCom ?? [];
        const newItems = info
          .map((com: { id_area: string, nom_commune: string }): { label: string, id: any } => ({ label: com.nom_commune, id: com.id_area }))

        this.tabCom = [...existing, ...newItems].sort((a, b) =>
          (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' })
        );
      });

    this.api
      .getHabitatsList(this.config['SHT'].id_bib_list_habitat)
      .subscribe((habs: any) => {
        if (!Array.isArray(habs) || habs.length === 0) return

        const existing = this.tabHab ?? [];
        const newItems = habs
          .map((hab: { cd_hab: string, lb_hab_fr: string }): { label: string, id: any } => ({ label: hab.lb_hab_fr, id: hab.cd_hab }))
        this.tabHab = [...existing, ...newItems]
          .sort((a, b) =>
            (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' }));
      });

    this.api.getVisitsYears().subscribe(years => {
      this.tabYears = years
    });
  }

  private checkPermission() {
    this.userService.check_user_cruved_visit('E').subscribe(ucruved => {
      this.isAllowed = ucruved;
    });
  }

  setPage(pageInfo: { offset: any }) {
    this.page.pageNumber = pageInfo.offset;
    if (this.storeService.shtConfig.pagination_serverside) {
      this.onSetParams('page', (pageInfo.offset + 1).toString());
    }
  }

  onEachFeature(feature: { properties: any }, layer: any) {
    let site = feature.properties;
    this.mapListService.layerDict[site.id_base_site] = layer;
    const customPopup = `<div class="title">${site.date_max}</div>`;
    const customOptions = {
      className: 'custom-popup'
    };
    layer.bindPopup(customPopup, customOptions);
    layer.on({
      click: () => {
        this.togglePopup(layer);
        this.onMapClick(site.id_base_site);
      }
    });

    // Manage color with date
    let currentStyle = this.storeService.getLayerStyle(site);
    layer.setStyle(currentStyle);

    // Add deflate to layer
    layer.addTo(this.deflateFeatures);
  }

  private onMapClick(id: string): void {
    const integerId = parseInt(id);
    this.mapListService.selectedRow = [];
    this.mapListService.selectedRow.push(this.mapListService.tableData[integerId]);
  }

  onRowSelect(row: { selected: any }) {
    let id = row.selected[0]['id_base_site'];
    const selectedLayer = this.mapListService.layerDict[id];
    this.mapListService.zoomOnSelectedLayer(this.map, selectedLayer);
    this.togglePopup(selectedLayer);
  }

  private togglePopup(selectedLayer: any) {
    // override toogle style map-list toggle the style of selected layer
    if (this.mapListService.selectedLayer !== undefined) {
      this.mapListService.selectedLayer.closePopup();
    }
    this.mapListService.selectedLayer = selectedLayer;
    this.mapListService.selectedLayer.openPopup();
  }

  onInfo(id_base_site: any) {
    this.router.navigate([`${this.config['SHT']['MODULE_URL']}/listVisit`, id_base_site]);
  }

  private addDeflateFeature() {
    // Init leaflet.deflate
    this.deflateFeatures = (L as any).deflate({
      minSize: 10,
      markerOptions: (layer: any) => {
        let color = this.storeService.getYearColor(layer['feature'].properties);
        let iconMarker = {
          icon: new L.Icon({
            iconUrl: `./modules/sht/assets/marker-icon-2x-${color}.png`,
            shadowUrl: `./modules/sht/assets/marker-shadow.png`,
            iconSize: [25, 41],
            iconAnchor: [12, 41],
            popupAnchor: [1, -34],
            shadowSize: [41, 41],
          }),
        };
        return iconMarker;
      }
    });
    this.deflateFeatures.addTo(this.map);
  }

  private addCustomControl() {
    let initzoomcontrol = new L.Control();
    initzoomcontrol.setPosition('topleft');
    initzoomcontrol.onAdd = () => {
      var container = L.DomUtil.create(
        'button',
        ' btn btn-sm btn-outline-shadow leaflet-bar leaflet-control leaflet-control-custom'
      );
      container.innerHTML =
        '<i class="material-icons" style="vertical-align: text-bottom">crop_free</i>';
      container.style.padding = '4px 4px 1px';
      container.title = "Réinitialiser l'emprise de la carte";
      container.onclick = () => {
        this.map.setView(this.center, this.zoom);
      };
      return container;
    };
    initzoomcontrol.addTo(this.map);
  }

  private addLegend() {
    let legend = new L.Control({ position: 'bottomright' });
    legend.onAdd = () => {
      return this.storeService.buildMapLegend();
    };
    legend.addTo(this.map);
  }

  private onSearchDate(event: any) {
    this.onSetParams('year', event);
    this.oldFilterDate = event;
  }

  private onSearchOrganisme(event: any) {
    this.onSetParams('organisme', event);
  }

  private onSearchCom(event: any) {
    this.onSetParams('commune', event);
  }

  private onSearchHab(event: any) {
    this.onSetParams('cd_hab', event);
  }

  private onSetParams(param: string, value: any) {
    this.storeService.queryString = this.storeService.queryString.set(param, value);
    this.storeService.saveQueryString();
    this.onChargeList(this.storeService.queryString);
  }

  private onDeleteParams(param: string) {
    this.storeService.queryString = this.storeService.queryString.delete(param);
    this.storeService.saveQueryString();
    this.onChargeList(this.storeService.queryString);
  }

  private onChargeList(param?: any) {
    this.loadingIndicator = true;
    this.api.getSites(param).subscribe(
      data => {
        this.page.totalElements = data[0].totalItems;
        this.page.size = data[0].items_per_page;
        this.sites = data[1];
        this.mapListService.loadTableData(data[1]);
        this.filteredData = this.mapListService.tableData;
        if (data[0].totalItems == 0) {
          let msg = "Aucune donnée n'est disponible avec ces paramètres.";
          this.toastr.warning(msg, '', {
            positionClass: 'toast-top-right'
          });
        }
        this.loadingIndicator = false;
      },
      error => {
        let msg =
          'Une erreur est survenue lors de la récupération des informations sur le serveur.';
        if (error.status == 404) {
          this.page.totalElements = 0;
          this.page.size = 0;
          this.filteredData = [];
        } else if (error.status == 403) {
          msg = "Vous n'êtes pas autorisé à afficher ces données.";
        } else {
          this.toastr.error(msg, '', {
            positionClass: 'toast-top-right'
          });
          console.log('Error getsites: ', error);
        }
        this.loadingIndicator = false;
      }
    );
  }
}
