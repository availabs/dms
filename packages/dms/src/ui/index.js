import React from "react";
import Layout from './components/Layout';
import LayoutGroup from './components/LayoutGroup'
import SideNav from './components/SideNav';
import Logo from './components/Logo';
import TopNav from './components/TopNav';
import Icon from './components/Icon';
import Button from './components/Button';
import ButtonSelect from './components/ButtonSelect';
import Label from './components/Label';
import Pill from './components/Pill';
import FieldSet from './components/FieldSet.jsx';
import Switch from './components/Switch';
import ColorPicker from "./components/Colorpicker";
import Tabs from "./components/Tabs";
import Drawer from "./components/Drawer";
import Input from "./components/Input"
import Textarea from "./components/Textarea"
import FileInput from "./components/FileInput"
import FieldLabel from "./components/FieldLabel"
import Dialog from "./components/Dialog";
import DialogActions from "./components/DialogActions";
import Modal from "./components/Modal";
import Select from "./components/Select";
import {DeleteModal} from "./components/DeleteModal";
import DraggableNav from "./components/draggableNav";
import DraggableMenu from "./components/nestableInHouse";
import Permissions from "./components/Permissions";
//import DraggableNavOld from "./components/nestable/draggableNav";
import Pagination from "./components/Pagination";
import Table from "./components/table";
import Card from "./components/Card";
import NavigableMenu from "./components/navigableMenu";
import DraggableList from "./components/DraggableList";
import Popup from "./components/Popup";
import Tooltip from "./components/Tooltip";
import DndList from "./components/DndList";
import ThemeToggle from "./components/ThemeToggle";
import ColumnTypes from "./columnTypes/index.jsx";
import { MultiSelectEdit as MultiSelect } from "./components/MultiSelect";

// Code-split: graph_new (+ its d3 deps) loads only when a graph renders. See
// planning/tasks/completed/bundle-split-initial-graph.md.
import { LazyGraph as Graph } from "./components/graph_new/lazyGraph";

const UI = {
	// --- Layout
	Layout,
	LayoutGroup,
	SideNav,
	TopNav,
	Logo,
	// --- Navigation
    NavigableMenu,
	DraggableNav,
	DraggableMenu,
	DraggableList,

	// --- Utilities
	Icon,
	Button,
  ButtonSelect,
	Dialog,
  DialogActions,
	Label,
	Pill,
  Popup,
  Tooltip,
  DndList,
  ThemeToggle,

	// --- Forms
	FieldSet,
	Switch,
	Input,
  Textarea,
	FileInput,
	FieldLabel,
	MultiSelect,
	Select,
	ColorPicker,
	Tabs,
	Drawer,
	Modal,
	DeleteModal,

	// -- Data Components
	Pagination,
	Table,
	Card,
	Graph,

	// -- Auth
	Permissions,

  // ------ component modes: {EditComp, ViewComp}
  ColumnTypes,
}

//console.log('UI - index - UI', UI, columnTypes)
export default UI;
